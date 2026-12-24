"use strict";

const { gateCheck } = require("../../../shared/review/scripts/validate-verdict");

function gateChecks({ evidence }) {
  const { upstream_gates: gates = {}, codeql_interpretation } = evidence.security;
  const codeql = gates.codeql === "success" && codeql_interpretation?.approval_eligible !== true
    ? "unavailable" : gates.codeql;
  return [
    gateCheck(codeql, "CodeQL coverage or results unverified"),
    gateCheck(gates.secret_scan, "Secret scan did not pass"),
    gateCheck(gates.dependency_vulnerability, "Vulnerability scan did not pass"),
    gates.dependency_malware === "success" && gates.dependency_malware_scope === "out_of_scope"
      ? { status: "not_applicable", detail: "No changed package versions to scan." }
      : gateCheck(gates.dependency_malware, "Malware scan did not pass"),
  ];
}

module.exports = {
  name: "RoboCop", gateChecks,
  scorecard: {
    icon: "🤖", role: "Security Officer", heading: "📋 Security Check",
    checks: ["CodeQL", "Secret Scan", "Vulnerability", "Malware", "Trust Boundaries", "Access Control", "Data Protection"],
    blocker: "🚨", suggestion: "🔎", fix: "🛡️",
  },
};
