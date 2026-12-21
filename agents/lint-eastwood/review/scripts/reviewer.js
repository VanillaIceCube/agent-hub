"use strict";

const name = "Lint Eastwood";

module.exports = {
  name,
  writeEvidence: require("./context"),
  format: {
    icon: "🤠",
    findings: "🔧 Build findings",
    evidence: "🧾 Check evidence",
    actions: "🛠️ Fix",
  },
  incomplete: {
    summary: "**Review incomplete; check failed.** This change is bigger than the byte budget in this town. I will not stamp a clean build on evidence I could not inspect from end to end.",
    action: "Break the change into smaller pull requests or intentionally raise my reviewed diff budget, then send it back through.",
  },
};
