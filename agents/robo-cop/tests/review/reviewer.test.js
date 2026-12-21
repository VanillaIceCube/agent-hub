"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { assess } = require("../../review/scripts/reviewer");

test("a model cannot grant itself CodeQL clearance", () => {
  const draft = { event: "APPROVE", codeqlApprovalEligible: true };
  for (const signal of [false, undefined, "true"]) {
    assert.match(assess(draft, { codeqlApprovalEligible: signal }).blocked, /CodeQL/);
  }
  assert.deepEqual(assess(draft, { codeqlApprovalEligible: true }), {});
  assert.deepEqual(assess({ event: "REQUEST_CHANGES" }, {}), {});
});
