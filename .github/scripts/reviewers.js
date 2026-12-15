"use strict";

const tasks = new Map([
  ["code-review-context.txt", {
    directory: "obi-wan/review",
    workflow: "AI Code Review",
    job: "Obi-Wan Code-nobi code review",
    reviewer: require("../../agents/obi-wan/review/scripts/reviewer"),
  }],
  ["build-review-context.txt", {
    directory: "lint-eastwood/review",
    workflow: "AI Build Sheriff Review",
    job: "Lint Eastwood build sheriff review",
    reviewer: require("../../agents/lint-eastwood/review/scripts/reviewer"),
  }],
  ["security-review-context.txt", {
    directory: "robo-cop/review",
    workflow: "AI Security Review",
    job: "RoboCop security review",
    reviewer: require("../../agents/robo-cop/review/scripts/reviewer"),
  }],
  ["security-alerts.json", { directory: "robo-cop/triage" }],
]);

// GitHub can report a standalone job or a reusable workflow's full check name.
const reviewChecks = {};
for (const { reviewer, workflow, job } of tasks.values()) {
  if (reviewer) reviewChecks[reviewer.name] = [job, `${workflow} / ${job}`];
}

function taskFor(filename) {
  const task = tasks.get(filename);
  if (!task) throw new Error("Unexpected reviewer context path");
  return task;
}

function reviewerFor(name) {
  for (const { reviewer } of tasks.values()) {
    if (reviewer && reviewer.name === name) return reviewer;
  }
  throw new Error("Unknown reviewer identity.");
}

module.exports = { reviewerFor, taskFor, reviewChecks };
