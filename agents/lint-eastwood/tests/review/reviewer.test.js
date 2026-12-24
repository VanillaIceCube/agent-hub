"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { gateChecks } = require("../../review/scripts/reviewer");

test("build scope and gate results independently determine the three scorecard rows", () => {
  const success = { lint_result: "success", test_result: "success", build_result: "success", build_scope: "required" };
  const statuses = changes => gateChecks({ gates: { ...success, ...changes } }).map(row => row.status);
  assert.deepEqual(statuses({}), ["passed", "passed", "passed"]);
  assert.deepEqual(statuses({ build_scope: "not-applicable" }), ["passed", "passed", "not_applicable"]);
  assert.deepEqual(statuses({ test_result: "failure" }), ["passed", "failed", "passed"]);
  assert.deepEqual(statuses({ build_result: "failure" }), ["passed", "passed", "failed"]);
  for (const key of Object.keys(success)) {
    for (const value of [undefined, "skipped", "cancelled", "unknown"]) {
      assert.equal(statuses({ [key]: value }).filter(status => status === "unavailable").length, 1);
    }
  }
});
