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

test("an unrelated missing answer cannot downgrade a blocking finding", () => {
  const finding = { path: "app.js", line: 4, severity: "high", body: "Missing guard", evidence: "No auth", action: "Check access" };
  const review = nativeReview({ event: "REQUEST_CHANGES", findings: [finding], actions: [], missing: ["pending question"] });
  assert.equal(review.event, "REQUEST_CHANGES");
  assert.match(review.comments[0].body, /Missing guard/);
  assert.match(review.actions[0], /pending question/);
});

test("head change stops publication before loading any model data", async () => {
  const github = { rest: { pulls: { get: async () => ({ data: { state: "open", head: { sha: "different" } } }) } } };
  const target = { repository: "VanillaIceCube/agent-hub", id: 1474964210, pr: 1, run: 3, attempt: 1,
    base: "a".repeat(40), head: "b".repeat(40) };
  const context = { payload: { repository: { id: target.id } } };
  const session = { target, role: "code", mode: "standard", started: Date.now(), reviewer: { login: "code[bot]" } };
  await assert.rejects(finalize({ github, context }, { ROLE: "code", SESSION: JSON.stringify(session) }), /Stale/);
});
