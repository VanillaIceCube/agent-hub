"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const reviewer = require("../../review/scripts/reviewer");
const { renderReviewBody } = require("../../../shared/review/scripts/verdict");

test("build findings keep failure evidence and next steps distinct", () => {
  const result = renderReviewBody({ reviewer, summary: "Tests failed.", findings: ["Missing fixture"],
    evidence: ["Unit test 12"], actions: ["Seed the fixture"] });
  assert.match(result, /Lint Eastwood.*Build findings.*Missing fixture.*Check evidence.*Unit test 12.*Fix.*Seed the fixture/s);
});

test("a combined Agent Hub job supplies only the test log and status for a test failure", () => {
  const inputs = { lint_evidence: JSON.stringify({ lint_log: "ok", test_log: "timeout", test_status: "failure", test_env: "private" }) };
  const resources = reviewer.collect({ repo: "agent-hub", inputs });
  assert.deepEqual(resources.lint_evidence, { lint_log: "ok" });
  assert.deepEqual(resources.test_evidence, { test_log: "timeout", test_status: "failure" });
  assert.deepEqual(reviewer.required({ gates: { lint_result: "success", test_result: "failure" } }), ["test_evidence"]);
  assert.deepEqual(reviewer.collect({ repo: "notoli", inputs }).test_evidence, {});
});
