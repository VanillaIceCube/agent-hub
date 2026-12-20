"use strict";

const fs = require("node:fs");
const { createHash } = require("node:crypto");
const { identity } = require("../../agents/shared/review/scripts/discussion");
const { validateTarget } = require("./prepare-review");
const { validate } = require("./submit-review");
const { collaborate, humanQuestion, reply } = require("./review-comments");

function host(env) {
  if (!/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(env.REVIEW_GATEWAY_HOST || "") ||
      env.REVIEW_GATEWAY_HOST.endsWith("openai.com")) throw new Error("Review gateway required");
  return "https://" + env.REVIEW_GATEWAY_HOST;
}

async function gateway(env, operation, body = {}) {
  if (!/^[a-zA-Z0-9_-]{32,}$/.test(env.REVIEW_KEY || "") || env.REVIEW_KEY.startsWith("sk-")) {
    throw new Error("Dedicated metering credential required");
  }
  const key = [env.REVIEW_KEY, env.GITHUB_RUN_ID, env.GITHUB_RUN_ATTEMPT].join(".");
  const response = await fetch(host(env) + "/" + operation, {
    redirect: "error", method: "POST", signal: AbortSignal.timeout(operation === "consult" ? 30000 : 8000),
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error("Budget, identity, duplicate or accounting check failed");
  return response.json();
}

function digest(text) {
  return createHash("sha256").update(text).digest("hex");
}

async function begin(env) {
  const { target, mode, role, question } = JSON.parse(fs.readFileSync("snapshot.json"));
  await gateway(env, "begin", { target, mode, role, started: Number(env.STARTED), run: Number(env.GITHUB_RUN_ID), attempt: Number(env.GITHUB_RUN_ATTEMPT) });
  if (mode === "reply") await gateway(env, "claim", { kind: "reply", key: digest(question.key) });
}

async function resolve({ github, context, core }, env) {
  if (env.ENABLED !== "true") throw new Error("Codex reviews require operator authorization");
  host(env);
  const started = Date.now();
  const inputs = JSON.parse(env.REVIEW_INPUTS);
  const manual = context.eventName === "workflow_dispatch";
  const mode = manual ? inputs.mode : "standard";
  if (!["standard", "preview", "deep", "reply"].includes(mode) ||
      (mode === "preview" && inputs.publish) || (manual && (context.ref !== "refs/heads/main" || mode === "standard")) ||
      (!manual && context.eventName !== "pull_request")) throw new Error("Invalid review mode");
  let pull = context.payload.pull_request;
  let run = context.runId;
  let attempt = Number(env.GITHUB_RUN_ATTEMPT);
  let tested = context.sha;
  if (manual) {
    pull = (await github.rest.pulls.get({ ...context.repo, pull_number: Number(inputs.pr) })).data;
    const evidence = (await github.rest.actions.getWorkflowRun({ ...context.repo, run_id: Number(inputs.run) })).data;
    if (evidence.event !== "pull_request" || evidence.head_sha !== pull.head.sha ||
        evidence.path !== ".github/workflows/ci-orchestrator.yml" ||
        !evidence.pull_requests?.some(item => item.number === pull.number && item.base.sha === pull.base.sha)) {
      throw new Error("Manual review requires an exact CI run");
    }
    run = evidence.id;
    attempt = evidence.run_attempt;
    tested = evidence.head_sha;
  }
  const repository = context.payload.repository;
  if (pull.state !== "open" || pull.head.repo?.id !== repository.id || pull.base.repo?.id !== repository.id ||
      pull.base.ref !== repository.default_branch) throw new Error("Untrusted pull request");
  validateTarget({ repository: repository.full_name, id: repository.id, pr: pull.number,
    base: pull.base.sha, head: pull.head.sha, run, attempt });
  let question = null;
  if (mode === "reply") {
    if (env.REPLIES !== "true" || !inputs.publish) throw new Error("Replies disabled");
    question = await humanQuestion(github, context.repo, pull, inputs.question, env.ROLE);
  }
  fs.writeFileSync("review-target.json", JSON.stringify({ pull, run, attempt, tested, mode, question, started }), { flag: "wx" });
  for (const [key, value] of Object.entries({ started, mode, pr: pull.number, author: pull.user.login,
    head: pull.head.sha, base: pull.base.sha })) core.setOutput(key, value);
}

function restore(context) {
  const saved = JSON.parse(fs.readFileSync("review-target.json"));
  context.payload.pull_request = saved.pull;
  context.runId = saved.run;
  context.sha = saved.tested;
  context.review = saved;
}

function nativeReview(draft) {
  const { question, head, missing, findings, ...review } = draft;
  review.comments = findings.map(({ path, line, severity, body, evidence, action }) => ({
    path, line, body: "[" + severity + "] " + body + "\n\n" + evidence + "\n\n" + action,
  }));
  if (missing.length) {
    review.event = "COMMENT";
    review.actions = [...review.actions, ...missing.map(gap => "Review incomplete — " + gap)];
    delete review.reconciliations;
  }
  return review;
}

async function finalize({ github, context, core }, env) {
  const session = JSON.parse(env.SESSION);
  const { mode, head, base, bot, implementation } = session;
  const role = env.ROLE;
  if (!["standard", "preview", "deep", "reply"].includes(mode) || !/^.+\[bot\]$/.test(bot)) {
    throw new Error("Invalid review identity");
  }
  const publish = env.PUBLISH === "true" && mode !== "preview";
  const pr = Number(session.pr);
  const deadline = Number(session.started) + 600000;
  const current = async () => {
    const { data } = await github.rest.pulls.get({ ...context.repo, pull_number: pr });
    if (data.state !== "open" || data.head.sha !== head || data.base.sha !== base ||
        data.head.repo?.id !== context.payload.repository.id || !(Date.now() < deadline)) throw new Error("Stale review");
    return data;
  };
  const pull = await current();
  if (implementation !== env.WORKFLOW_SHA) throw new Error("Implementation changed");
  if (publish) {
    const writer = await identity(github, env.APP_SLUG);
    if (writer.login !== bot || writer.id !== Number(session.bot_id)) throw new Error("Publisher identity mismatch");
  }
  core.setOutput("slug", bot.replace(/\[bot\]$/, ""));
  const result = JSON.parse(fs.readFileSync("candidate/draft.json"));
  const { target } = result;
  validateTarget(target);
  if (result.role !== role || target.id !== context.payload.repository.id || target.pr !== pr ||
      target.head !== head || target.base !== base || target.workflow !== implementation ||
      target.run !== Number(session.evidence_run) || target.attempt !== Number(session.evidence_attempt) ||
      result.reads < 1 || result.reads > 30 || !Number.isSafeInteger(result.reads)) throw new Error("Foreign candidate");
  const draft = validate(result.draft, { role, head, approve: session.approve === "true",
    major: session.major === "true", question: mode === "reply" });
  if (session.complete !== "true" && !draft.missing.length) throw new Error("Incomplete evidence");
  const meter = (action, value) => gateway(env, action, value);
  const channel = { github, repo: context.repo, role, pull, current, meter, digest, deadline };
  if (mode === "standard" && publish && env.COLLABORATION === "true") {
    await collaborate(channel, draft);
  } else if (draft.question?.material) {
    draft.missing.push(draft.question.text);
  }
  const usage = await meter("finish");
  if (!Number.isSafeInteger(usage.calls) || usage.calls < 1 || usage.calls > 12) throw new Error("Accounting missing");
  core.info(JSON.stringify({ role, head, calls: usage.calls, reservedMicroUSD: usage.reservedMicroUSD, reads: result.reads }));
  await current();
  if (mode === "reply") {
    if (!publish || env.REPLIES !== "true" || draft.missing.length) throw new Error("Reply unavailable");
    await reply(channel, JSON.parse(session.question), draft);
    return;
  }
  core.setOutput("incomplete", draft.missing.length > 0);
  core.setOutput("review", JSON.stringify(nativeReview(draft)));
}

if (require.main === module) begin(process.env).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});

module.exports = { resolve, restore, begin, gateway, finalize, nativeReview, digest };
