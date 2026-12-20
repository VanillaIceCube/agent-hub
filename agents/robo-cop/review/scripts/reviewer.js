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
  assess,
  format: {
    icon: "🤖",
    findings: "⚠️ Security findings",
    evidence: "📋 Evidence",
    actions: "▶️ Directive",
  },
};
