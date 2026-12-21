"use strict";

// Operational ceilings are shared by the trusted gateway and its local clients.
const limits = Object.freeze({
  reviewMs: 600000,
  modelCalls: 12,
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
