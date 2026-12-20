"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { parseReview } = require("../../review/scripts/verdict");

const reviewer = { name: "Reviewer" };

test("malformed or unrecognized model output never produces an approval", () => {
  for (const input of ["", "{", "[]", '{"event":"APPROVE"}', '{"event":"OTHER","summary":"fine"}']) {
    assert.ok(parseReview(input, reviewer, {}).unavailable);
  }
  const valid = parseReview('{"event":"APPROVE","summary":"  reviewed  "}', reviewer, {});
  assert.equal(valid.summary, "reviewed");
  assert.equal(valid.parsed.event, "APPROVE");
});
