"use strict";

const { gateCheck } = require("../../../shared/review/scripts/validate-verdict");

function gateChecks({ gates }) {
  let build = gateCheck(gates.build_result, "Build did not pass");
  if (gates.build_result === "success") {
    if (gates.build_scope === "not-applicable") {
      build = { status: "not_applicable", detail: "No application build applies to this change." };
    } else if (gates.build_scope !== "required") {
      build = { status: "unavailable", detail: "Build scope unavailable" };
    }
  }
  return [
    gateCheck(gates.lint_result, "Lint did not pass"),
    gateCheck(gates.test_result, "Tests did not pass"),
    build,
  ];
}

module.exports = {
  name: "Lint Eastwood", gateChecks,
  scorecard: {
    icon: "🤠", role: "Build Sheriff", heading: "🧾 Check",
    checks: ["Lint", "Tests", "Build"],
    blocker: "🧨", suggestion: "🌵", fix: "🧰",
  },
};
