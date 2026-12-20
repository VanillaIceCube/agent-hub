"use strict";

const tasks = new Map([
  ["code", {
    app: 4276219,
    directory: "obi-wan/review",
    workflow: "AI Code Review",
    job: "Obi-Wan Code-nobi code review",
    reviewer: require("../../agents/obi-wan/review/scripts/reviewer"),
  }],
  ["build", {
    app: 4271110,
    directory: "lint-eastwood/review",
    workflow: "AI Build Sheriff Review",
    job: "Lint Eastwood build sheriff review",
    reviewer: require("../../agents/lint-eastwood/review/scripts/reviewer"),
  }],
  ["security", {
    app: 4271112,
    directory: "robo-cop/review",
    workflow: "AI Security Review",
    job: "RoboCop security review",
    reviewer: require("../../agents/robo-cop/review/scripts/reviewer"),
  }],
]);

// GitHub can report a standalone job or a reusable workflow's full check name.
const reviewChecks = {};
for (const { reviewer, workflow, job } of tasks.values()) {
  if (reviewer) reviewChecks[reviewer.name] = [job, `${workflow} / ${job}`];
}

function taskFor(role) {
  const task = tasks.get(role);
  if (!task) throw new Error("Expected a PR reviewer");
  return task;
}

function reviewerFor(name) {
  for (const { reviewer } of tasks.values()) {
    if (reviewer && reviewer.name === name) return reviewer;
  }
  throw new Error("Unknown reviewer identity.");
}

module.exports = { reviewerFor, taskFor, reviewChecks };
