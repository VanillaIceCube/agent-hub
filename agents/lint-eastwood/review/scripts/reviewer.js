"use strict";

function approvalBlockers({ gates }) {
  const blockers = [];
  if (gates.lint_result !== "success") blockers.push("Lint did not pass");
  if (gates.test_result !== "success") blockers.push("Tests did not pass");
  return blockers;
}

module.exports = {
  name: "Lint Eastwood", approvalBlockers,
  scorecard: {
    icon: "🤠", role: "Build Sheriff", heading: "🧾 Check",
    checks: ["Lint", "Tests", "Build & workflows"],
    blocker: "🧨", suggestion: "🌵", fix: "🧰",
  },
};
