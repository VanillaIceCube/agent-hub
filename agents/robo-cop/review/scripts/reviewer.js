"use strict";

const name = "RoboCop";

function assess({ event }, { codeqlApprovalEligible }) {
  if (event === "APPROVE" && codeqlApprovalEligible !== true) {
    return { blocked: "RoboCop cannot approve without verified CodeQL evidence." };
  }
  return {};
}

function prerequisites(repo) {
  const checks = ["codeql_result", "secret_scan_result", "dependency_vulnerability_result"];
  if (repo !== "infrastructure") checks.push("dependency_malware_result");
  return checks;
}

function required(resources) {
  if (!resources["security-evidence"]) throw new Error("Missing scanner evidence");
  return ["security-evidence"];
}

module.exports = {
  prerequisites, required,
  files: ["security-evidence"],
  canApprove: env => env.CODEQL_OK === "true",
  name,
  assess,
  format: {
    icon: "🤖",
    findings: "⚠️ Security findings",
    evidence: "📋 Evidence",
    actions: "▶️ Directive",
  },
};
