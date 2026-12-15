"use strict";

const name = "RoboCop";

function assess({ event }, { codeqlApprovalEligible }) {
  if (event === "APPROVE" && codeqlApprovalEligible !== true) {
    return { blocked: "RoboCop cannot approve without verified CodeQL evidence." };
  }
  return {};
}

module.exports = {
  name,
  writeEvidence: require("./context"),
  assess,
  format: {
    icon: "🤖",
    findings: "⚠️ Security findings",
    evidence: "📋 Evidence",
    actions: "▶️ Directive",
  },
  incomplete: {
    summary: "**REVIEW INCOMPLETE. DIRECTIVE: CHECK FAILED. SECURITY VERDICT: WITHHELD.** DIFF SIZE EXCEEDS AUTHORIZED REVIEW PARAMETERS. PARTIAL EVIDENCE DOES NOT CONSTITUTE SECURITY CLEARANCE.",
    action: "REDUCE DIFF SCOPE OR AUTHORIZE A HIGHER REVIEW BUDGET, THEN RESUBMIT FOR SECURITY SCAN.",
  },
};
