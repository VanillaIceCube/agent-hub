"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { nativeReview, finalize } = require("../../scripts/review-session");

test("incomplete candidates withhold approval and cannot resolve threads", () => {
  const review = nativeReview({ event: "APPROVE", findings: [], actions: [], questions: [{ text: "private draft" }], missing: ["test log"], reconciliations: [{}] });
  assert.equal(review.event, "COMMENT");
  assert.equal(review.reconciliations, undefined);
  assert.equal(review.questions, undefined);
  assert.match(review.actions[0], /test log/);
});

test("head change stops publication before loading any model data", async () => {
  const github = { rest: { pulls: { get: async () => ({ data: { state: "open", head: { sha: "different" } } }) } } };
  await assert.rejects(finalize({ github, context: {} }, { SESSION: '{"head":"old","mode":"standard","bot":"code[bot]"}' }), /Stale/);
});
