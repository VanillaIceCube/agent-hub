"use strict";

const { limits } = require("../../../agents/shared/core/scripts/policy");
const { loadReview } = require("../../scripts/review-session");
const { handoff } = require("../../scripts/review-comments");
const { writeTask } = require("../../scripts/triage-task");

async function exchange(runtime, env) {
  const turn = Number(env.ROUND);
  if (!Number.isInteger(turn) || turn < 1 || turn > limits.rounds || (turn === 1 && env.TASK_DIGEST)) throw new Error("Invalid round");
  const { collaboration, channel, draft, session, answers } = await loadReview(runtime, env);
  if (!collaboration) throw new Error("Unauthorized handoff");
  const { active, task } = await handoff({ ...channel, turn, answers }, draft);
  runtime.core.setOutput("active", String(active));
  if (task) writeTask({ ...env, IMPLEMENTATION: session.target.workflow }, task);
}

module.exports = { exchange };
