"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { prepare } = require("../../review/scripts/reviewer");

test("both build results are required for approval", () => {
  const success = { lint_result: "success", test_result: "success" };
  assert.equal(prepare({ gates: success }), true);
  for (const key of Object.keys(success)) {
    for (const value of [undefined, "failure", "skipped", "cancelled", "unknown"]) {
      assert.equal(prepare({ gates: { ...success, [key]: value } }), false);
    }
  }
});
