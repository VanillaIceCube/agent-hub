"use strict";

// Only the publisher supplies Markdown. Keep each model field on one line and inside its own cell.
function plain(value) {
  return value.trim().replace(/\s+/gu, " ").replace(/[&<>|\\`*_~[\]@#]/gu, char => "&#" + char.codePointAt(0) + ";");
}

function inlineComment(finding, number, style) {
  const { path, line, blocking, title, quote, impact, fix } = finding;
  const icon = blocking ? style.blocker : style.suggestion;
  const body = [
    `### ${icon} ${plain(title)} · ${blocking ? "Blocking" : "Optional"} [${number}]`,
    "",
    "> " + plain(quote),
    "",
    `| ${blocking ? "⚠️ Impact" : "💡 Why"} | ${style.fix} ${blocking ? "Fix" : "Try"} |`,
    "| :--- | :--- |",
    `| ${plain(impact)} | ${plain(fix)} |`,
  ].join("\n");
  return { path, line, side: "RIGHT", body };
}

function formatReview({ name, scorecard: style }, review, upgradeDetails) {
  const verdicts = {
    APPROVE: "✅ Approved",
    COMMENT: style.suggestion + " Suggestions",
    REQUEST_CHANGES: style.blocker + " Changes requested",
  };
  const statuses = {
    passed: "✅ Passed", failed: style.blocker + " Failed", suggestion: style.suggestion + " Suggestion",
    skipped: "⏭️ Skipped", unavailable: "❔ Unavailable", not_applicable: "➖ Not applicable", not_reviewed: "⬜ Not reviewed",
  };
  const references = style.checks.map(() => []);
  const comments = review.findings.map((finding, i) => {
    if (finding.check !== null) references[finding.check - 1].push(`[${i + 1}]`);
    return inlineComment(finding, i + 1, style);
  });
  const lines = [
    `### ${style.icon} ${name} · ${style.role} · ${verdicts[review.verdict]}`,
    "",
    "> " + plain(review.summary),
    "",
    `| ${style.heading} | 📊 Result |`,
    "| --- | --- |",
  ];
  review.checks.forEach(({ status, detail }, i) => {
    const refs = references[i].length ? " **" + references[i].join(" ") + "**" : "";
    lines.push(`| **${style.checks[i]}** | **${statuses[status]}** · ${plain(detail)}${refs} |`);
  });
  if (review.general_suggestion) {
    lines.push("", "---", "", "#### 📝 General suggestion · Optional", "", plain(review.general_suggestion));
  }
  if (upgradeDetails?.length) {
    lines.push("", "## 📦 Major upgrade brief", "");
    for (const [label, value] of upgradeDetails) lines.push(`- **${label}:** ${plain(value)}`);
  }
  return { summary: lines.join("\n"), comments };
}

module.exports = { formatReview };
