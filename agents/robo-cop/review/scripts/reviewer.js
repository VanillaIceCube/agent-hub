"use strict";

function approvalBlockers({ evidence }) {
  const { upstream_gates, codeql_interpretation } = evidence.security;
  const blockers = [];
  if (codeql_interpretation?.approval_eligible !== true) blockers.push("CodeQL coverage or results unverified");
  if (upstream_gates?.secret_scan !== "success") blockers.push("Secret scan did not pass");
  if (upstream_gates?.dependency_vulnerability !== "success") blockers.push("Vulnerability scan did not pass");
  if (upstream_gates?.dependency_malware !== "success") blockers.push("Malware scan did not pass");
  return blockers;
}

module.exports = {
  name: "RoboCop", approvalBlockers,
  scorecard: {
    icon: "🤖", role: "Security Officer", heading: "📋 Security check",
    checks: ["CodeQL", "Secret scan", "Dependencies"],
    blocker: "🚨", suggestion: "🔎", fix: "🛡️",
  },
};
