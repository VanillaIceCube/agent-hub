"use strict";

const fs = require("node:fs");
const { validateTarget } = require("../../../agents/shared/core/scripts/judeverse");
const { humanQuestion } = require("../../scripts/review-comments");

async function resolveReview({ github, context, core }, env) {
  const started = Date.now();
  const inputs = JSON.parse(env.REVIEW_INPUTS);
  const manual = context.eventName === "workflow_dispatch";
  const mode = manual ? inputs.mode : "standard";
  if (env.ENABLED !== "true" && !(manual && mode === "preview")) {
    throw new Error("Review publication is disabled. Only a manual preview is available.");
  }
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
  for (const [key, value] of Object.entries({ mode, author: pull.user.login,
    head: pull.head.sha, base: pull.base.sha })) core.setOutput(key, value);
}

module.exports = { resolveReview };
