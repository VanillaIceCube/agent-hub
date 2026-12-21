"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { parseReview, incompleteReview } = require("../../review/scripts/verdict");

const reviewer = { name: "Reviewer", incomplete: { summary: "Too large", action: "Split the change" } };

test("malformed or unrecognized model output never produces an approval", () => {
  for (const input of ["", "{", "[]", '{"event":"APPROVE"}', '{"event":"OTHER","summary":"fine"}']) {
    assert.ok(parseReview(input, reviewer, {}).unavailable);
  }
  const valid = parseReview('{"event":"APPROVE","summary":"  reviewed  "}', reviewer, {});
  assert.equal(valid.summary, "reviewed");
  assert.equal(valid.parsed.event, "APPROVE");
});

test("only verified over-budget evidence produces an incomplete comment", () => {
  assert.throws(() => incompleteReview(reviewer, "100", "100"), /larger/);
  const result = incompleteReview(reviewer, "101", "100");
  assert.equal(result.parsed.event, "COMMENT");
  assert.equal(result.summary, reviewer.incomplete.summary);
});
