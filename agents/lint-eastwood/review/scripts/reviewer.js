"use strict";

const { clip } = require("../../../shared/core/scripts/text");
const name = "Lint Eastwood";

function collect({ repo, inputs }) {
  const reports = JSON.parse(inputs.lint_evidence || "{}");
  // Agent Hub reports lint and test output from one job. Never use a test log to explain a lint failure.
  const combined = repo === "agent-hub" && !inputs.test_evidence;
  const tests = combined ? reports : JSON.parse(inputs.test_evidence || "{}");
  const select = (report, prefix) => Object.fromEntries(Object.entries(report)
    .filter(([key]) => key.startsWith(prefix) && /_(log|status)$/.test(key))
    .map(([key, value]) => [key, clip(value, 8000)]));
  return {
    lint_evidence: select(reports, combined ? "lint_" : ""),
    test_evidence: select(tests, combined ? "test_" : ""),
  };
}

module.exports = {
  prerequisites: () => ["lint_result", "test_result"],
  collect,
  required: ({ gates }) => ["lint", "test"].filter(key => gates[key + "_result"] === "failure")
    .map(key => key + "_evidence"),
  name,
  format: {
    icon: "🤠",
    findings: "🔧 Build findings",
    evidence: "🧾 Check evidence",
    actions: "🛠️ Fix",
  },
};
