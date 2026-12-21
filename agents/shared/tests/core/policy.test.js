"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { limits, reviewers, roles } = require("../../core/scripts/policy");

test("review deadlines and per-head limits are bounded and immutable", () => {
  assert.deepEqual(reviewers, ["code", "build", "security"]);
  assert.equal(new Set(roles).size, roles.length);
  assert.deepEqual([limits.rounds, limits.questions, limits.consultations, limits.humanReplies], [3, 10, 6, 2]);
  assert.deepEqual([limits.modelCalls, limits.reviewMs, limits.evidenceReads], [12, 600000, 30]);
  assert.ok(limits.readinessMs + limits.answersMs + limits.publishingReserveMs < limits.reviewMs);
  assert.throws(() => { limits.rounds++; });
});
