"use strict";

// Bound the work and public discussion on each pull request.
const limits = Object.freeze({
  reviewMs: 600000,
  evidenceReads: 30,
  rounds: 3,
  questions: 10,
  consultations: 6,
  humanReplies: 2,
  readinessMs: 120000,
  answersMs: 75000,
  publishingReserveMs: 15000,
});

const reviewers = Object.freeze(["code", "build", "security"]);
const triage = Object.freeze(["issues", "alerts"]);
const roles = Object.freeze([...reviewers, ...triage]);

module.exports = { limits, reviewers, triage, roles };
