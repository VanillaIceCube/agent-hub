"use strict";

const { limits } = require("../../agents/shared/core/scripts/policy");
const fs = require("node:fs");
const { isDeepStrictEqual } = require("node:util");
const { digest, gateway, finish } = require("./metering");
const { readDecision } = require("./triage-task");
const { identity } = require("../../agents/shared/review/scripts/discussion");
const { validateTarget } = require("../../agents/shared/core/scripts/judeverse");
const { validate } = require("./submit-review");
const { respond, reply } = require("./review-comments");

async function begin(env) {
  const { target, mode, role, question, started } = JSON.parse(fs.readFileSync("snapshot.json"));
  await gateway(env, "begin", { target, mode, role, started, run: Number(env.GITHUB_RUN_ID), attempt: Number(env.GITHUB_RUN_ATTEMPT) });
  if (mode === "reply") await gateway(env, "claim", { kind: "reply", key: digest(question.key) });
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
    if (review.event === "APPROVE") review.event = "COMMENT";
    review.actions = [...review.actions, ...missing.map(gap => "Review incomplete — " + gap)];
    delete review.reconciliations;
  }
  return review;
}

async function verifyPull(github, context, target, deadline) {
  const { data } = await github.rest.pulls.get({ ...context.repo, pull_number: target.pr });
  if (data.state !== "open" || data.number !== target.pr || data.head.sha !== target.head ||
      data.base.sha !== target.base || target.id !== context.payload.repository.id ||
      data.head.repo?.id !== target.id || data.base.repo?.id !== target.id) throw new Error("Stale review");
  if (!(Date.now() < deadline)) throw new Error("Review deadline passed");
  return data;
}

async function loadReview({ github, context }, env) {
  const session = JSON.parse(env.SESSION);
  const { mode, target, reviewer, started } = session;
  validateTarget(target);
  const { workflow: implementation } = target;
  const role = env.ROLE;
  if (!["standard", "preview", "deep", "reply"].includes(mode) || role !== session.role ||
      !Number.isSafeInteger(started) ||
      !/^.+\[bot\]$/.test(reviewer.login)) {
    throw new Error("Invalid review identity");
  }
  const publish = env.PUBLISH === "true" && mode !== "preview";
  const deadline = started + limits.reviewMs;
  const current = () => verifyPull(github, context, target, deadline);
  const pull = await current();
  if (implementation !== env.WORKFLOW_SHA) throw new Error("Implementation changed");
  if (publish) {
    const writer = await identity(github, env.APP_SLUG);
    if (writer.login !== reviewer.login || writer.id !== reviewer.id) throw new Error("Publisher identity mismatch");
  }
  const result = JSON.parse(fs.readFileSync("candidate/draft.json"));
  // Only the evidence job can supply the session. The candidate is untrusted.
  if (result.role !== role || !isDeepStrictEqual(result.target, target) ||
      !Number.isSafeInteger(result.reads) || result.reads < 1 || result.reads > limits.evidenceReads) {
    throw new Error("Foreign candidate");
  }
  const draft = validate(result.draft, session);
  if (session.complete !== true && !draft.missing.length) throw new Error("Incomplete evidence");
  const meter = (action, value) => gateway(env, action, value);
  const channel = { github, repo: context.repo, role, pull, current, meter, digest, deadline };
  const collaboration = mode === "standard" && publish && env.COLLABORATION === "true";
  const answers = collaboration && env.TASK_DIGEST ? readDecision({ ...env, IMPLEMENTATION: implementation }, "answers") : null;
  return { session, publish, channel, draft, collaboration, answers, reads: result.reads };
}

async function finalize(runtime, env) {
  const { core } = runtime;
  const { session, publish, channel, draft, collaboration, answers, reads } = await loadReview(runtime, env);
  const { role, current } = channel;
  const { mode, target: { head } } = session;
  if (collaboration) {
    await respond(channel, draft, answers);
  } else {
    for (const q of draft.questions || []) if (q.material) draft.missing.push(q.text);
  }
  const usage = await finish(env);
  core.info(JSON.stringify({ role, head, reads, ...usage }));
  await current();
  if (mode === "reply") {
    if (!publish || env.REPLIES !== "true" || draft.missing.length) throw new Error("Reply unavailable");
    await reply(channel, session.question, draft);
    return;
  }
  core.setOutput("incomplete", draft.missing.length > 0);
  core.setOutput("review", JSON.stringify(nativeReview(draft)));
}

if (require.main === module) begin(process.env).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});

module.exports = { restore, begin, verifyPull, loadReview, finalize, nativeReview };
