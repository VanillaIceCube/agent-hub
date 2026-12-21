"use strict";

const { setTimeout: wait } = require("node:timers/promises");
const { limits, reviewers } = require("../../../agents/shared/core/scripts/policy");
const { loadReview } = require("../../scripts/review-session");
const { publishRound, handoff } = require("../../scripts/review-comments");
const { writeTask } = require("../../scripts/triage-task");

// Drafts run concurrently. Order the short comment writes so two reviewers
// cannot spend the last question slot simultaneously. Artifacts carry no messages.
async function waitForPosts({ github, context }, env, previousOnly, sleep = wait, now = Date.now) {
  const { target, started } = JSON.parse(env.SESSION);
  const index = reviewers.indexOf(env.ROLE);
  if (index < 0 || target.run !== context.runId || target.attempt !== Number(env.GITHUB_RUN_ATTEMPT)) {
    throw new Error("Unexpected discussion attempt");
  }
  const roles = previousOnly ? reviewers.slice(0, index) : reviewers;
  if (!roles.length) return;
  const deadline = Math.min(started + limits.reviewMs - limits.publishingReserveMs, now() + limits.readinessMs);
  while (now() < deadline) {
    const pending = new Set(roles.map(role => `posted-${target.attempt}-r${env.ROUND}-${role}`));
    for (let page = 1; page <= 5; page++) {
      const { data } = await github.rest.actions.listWorkflowRunArtifacts({
        ...context.repo, run_id: target.run, page, per_page: 100,
      });
      for (const item of data.artifacts) if (!item.expired) pending.delete(item.name);
      if (!pending.size) return;
      if (page * 100 >= data.total_count) break;
    }
    await sleep(Math.min(4000, deadline - now()));
  }
  throw new Error("Reviewer discussion did not reach the expected round");
}

async function exchange(runtime, env, posting = false) {
  const turn = Number(env.ROUND);
  if (!Number.isInteger(turn) || turn < 1 || turn > limits.rounds || (turn === 1 && env.TASK_DIGEST)) throw new Error("Invalid round");
  const { collaboration, channel, draft, session, answers } = await loadReview(runtime, env);
  if (!collaboration) throw new Error("Unauthorized handoff");
  if (posting) {
    await publishRound({ ...channel, turn, answers }, draft);
    require("node:fs").writeFileSync("posted.txt", env.ROLE, { flag: "wx" });
    return;
  }
  const { active, task } = await handoff({ ...channel, turn }, draft);
  runtime.core.setOutput("active", String(active));
  if (task) writeTask({ ...env, IMPLEMENTATION: session.target.workflow }, task);
}

module.exports = { exchange, waitForPosts };
