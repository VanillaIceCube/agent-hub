"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { approvalBlockers } = require("../../review/scripts/reviewer");

test("both build results are required for approval", () => {
  const success = { lint_result: "success", test_result: "success" };
  assert.deepEqual(approvalBlockers({ gates: success }), []);
  for (const key of Object.keys(success)) {
    for (const value of [undefined, "failure", "skipped", "cancelled", "unknown"]) {
      assert.deepEqual(approvalBlockers({ gates: { ...success, [key]: value } }),
        [key === "lint_result" ? "Lint did not pass" : "Tests did not pass"]);
    }
  }
});
