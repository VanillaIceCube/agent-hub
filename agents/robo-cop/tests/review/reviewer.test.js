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

test("scanner prerequisites and CodeQL clearance are independent of the model", () => {
  const { prerequisites, required, canApprove } = require("../../review/scripts/reviewer");
  assert.ok(prerequisites("agent-hub").includes("dependency_malware_result"));
  assert.ok(!prerequisites("infrastructure").includes("dependency_malware_result"));
  assert.throws(() => required({}), /scanner evidence/);
  assert.equal(canApprove({}), false);
  assert.equal(canApprove({ CODEQL_OK: "true" }), true);
});
