"use strict";

const { clip } = require("../../../shared/core/scripts/text");
const name = "Lint Eastwood";

function collect({ repo, inputs }) {
  const resources = {};
  for (const key of ["lint_evidence", "test_evidence"]) {
    const report = JSON.parse(inputs[key] || "{}");
    resources[key] = Object.fromEntries(Object.entries(report)
      .filter(([k]) => /_(log|status)$/.test(k)).map(([k, value]) => [k, clip(value, 8000)]));
  }
  // Agent Hub runs both sets of checks in one upstream job.
  if (repo === "agent-hub" && !inputs.test_evidence) {
    resources.test_evidence = Object.fromEntries(Object.entries(resources.lint_evidence)
      .filter(([key]) => key.startsWith("test_")));
  }
  return resources;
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
