"use strict";

const { limits } = require("../../agents/shared/core/scripts/policy");
const fs = require("node:fs");
const { host, digest, gateway } = require("./metering");
const { readDecision } = require("./triage-task");
const { identity } = require("../../agents/shared/review/scripts/discussion");
const { validateTarget } = require("../../agents/shared/core/scripts/judeverse");
const { validate } = require("./submit-review");
const { respond, humanQuestion, reply } = require("./review-comments");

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
  const { questions, head, missing, findings, ...review } = draft;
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

async function loadReview({ github, context, core }, env) {
  const session = JSON.parse(env.SESSION);
  const { mode, head, base, bot, implementation } = session;
  const role = env.ROLE;
  if (!["standard", "preview", "deep", "reply"].includes(mode) || !/^.+\[bot\]$/.test(bot)) {
    throw new Error("Invalid review identity");
  }
  const publish = env.PUBLISH === "true" && mode !== "preview";
  const pr = Number(session.pr);
  const deadline = Number(session.started) + limits.reviewMs;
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
      result.reads < 1 || result.reads > limits.evidenceReads || !Number.isSafeInteger(result.reads)) throw new Error("Foreign candidate");
  const draft = validate(result.draft, { role, head, approve: session.approve === "true",
    major: session.major === "true", question: mode === "reply" });
  if (session.complete !== "true" && !draft.missing.length) throw new Error("Incomplete evidence");
  const meter = (action, value) => gateway(env, action, value);
  const channel = { github, repo: context.repo, role, pull, current, meter, digest, deadline };
  const collaboration = mode === "standard" && publish && env.COLLABORATION === "true";
  const answers = collaboration && env.TASK_DIGEST ? readDecision({ ...env, IMPLEMENTATION: implementation }, "answers") : null;
  return { session, publish, channel, draft, collaboration, answers, reads: result.reads };
}

async function finalize(runtime, env) {
  const { core } = runtime;
  const { session, publish, channel, draft, collaboration, answers, reads } = await loadReview(runtime, env);
  const { role, meter, current } = channel;
  const { mode, head } = session;
  if (collaboration) {
    await respond(channel, draft, answers);
  } else {
    for (const q of draft.questions || []) if (q.material) draft.missing.push(q.text);
  }
  const usage = await meter("finish");
  if (!Number.isSafeInteger(usage.calls) || usage.calls < 1 || usage.calls > limits.modelCalls) throw new Error("Accounting missing");
  core.info(JSON.stringify({ role, head, calls: usage.calls, reservedMicroUSD: usage.reservedMicroUSD, reads }));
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

module.exports = { resolve, restore, begin, loadReview, finalize, nativeReview };
