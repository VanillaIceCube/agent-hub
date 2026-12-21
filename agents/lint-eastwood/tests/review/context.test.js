"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const writeEvidence = require("../../review/scripts/context");

function context(lint, tests) {
  let result = "";
  writeEvidence(chunk => { result += chunk; }, {
    LINT_RESULT: "success", TEST_RESULT: "failure",
    LINT_EVIDENCE: JSON.stringify(lint), TEST_EVIDENCE: JSON.stringify(tests),
  });
  return result;
}

test("build reviews include the reported gate logs and fail on a missing log", () => {
  for (const [lint, suite] of [
    ["lint_frontend", "test_backend"], ["lint_infrastructure", "test_release"],
  ]) {
    const evidence = context(
      { [lint + "_status"]: "success", [lint + "_log"]: "lint output" },
      { [suite + "_status"]: "failure", [suite + "_log"]: "failed assertion" },
    );
    assert.ok(evidence.includes(lint + "_log ---\nlint output"));
    assert.ok(evidence.includes(suite + "_status: failure"));
    assert.ok(evidence.includes(suite + "_log ---\nfailed assertion"));
  }

  assert.throws(() => context({}, { test_release_status: "failure" }), /Missing diagnostic log for test_release/);
});
