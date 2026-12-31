"use strict";

// Only the publisher supplies Markdown. Keep each model field on one line and inside its own cell.
function plain(value) {
  return value.trim().replace(/\s+/gu, " ").replace(/[&<>|\\`*_~[\]@#]/gu, char => "&#" + char.codePointAt(0) + ";");
}

function formatFinding(finding, number, style) {
  const { path, line, blocking, title, quote, impact, fix } = finding;
  const icon = blocking ? style.blocker : style.suggestion;
  const body = [
    `### ${icon} ${plain(title)} · ${blocking ? "Blocking" : "Optional"} [${number}]`,
    "",
    "> " + plain(quote),
    ...(finding.changelog?.evidence?.trim() ? ["", "**Evidence** " + plain(finding.changelog.evidence)] : []),
    "",
    `| ${blocking ? "⚠️ Impact" : "💡 Why"} | ${style.fix} ${blocking ? "Fix" : "Try"} |`,
    "| :--- | :--- |",
    `| ${plain(impact)} | ${plain(fix)} |`,
  ].join("\n");
  return { path, line, side: "RIGHT", body };
}

function formatReview({ name, scorecard: style }, review, upgradeDetails, receipts = [], failure) {
  const verdicts = {
    APPROVE: "✅ Approved",
    COMMENT: failure ? "⚠️ Bookkeeping Incomplete" : style.suggestion + " Suggestions",
    REQUEST_CHANGES: style.blocker + " Changes Requested",
  };
  const statuses = {
    passed: "✅ Passed", failed: style.blocker + " Failed", suggestion: style.suggestion + " Suggestion",
    skipped: "⏭️ Skipped", unavailable: "❔ Unavailable", not_applicable: "➖ Not applicable", not_reviewed: "⬜ Not reviewed",
  };
  const references = style.checks.map(() => []);
  const findings = review.findings.map((finding, i) => {
    if (finding.check !== null) references[finding.check - 1].push(`[${i + 1}]`);
    return formatFinding(finding, i + 1, style);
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
    const change = receipts[i];
    const prefix = change && status === "passed" ? "" : " **" + statuses[status] + "** ·";
    const receipt = change ? " **📝 Updated** · " + plain(change) : "";
    lines.push(`| **${style.checks[i]}** |${receipt}${prefix} ${plain(detail)}${refs} |`);
  });
  if (failure) lines.push("", "**⚠️ Bookkeeping** · " + plain(failure));
  const comments = [];
  for (const finding of findings) {
    if (finding.path === null) lines.push("", finding.body);
    else comments.push(finding);
  }
  if (review.general_suggestion) {
    lines.push("", "---", "", "#### 📝 General Suggestion · Optional", "", plain(review.general_suggestion));
  }
  if (upgradeDetails?.length) {
    lines.push("", "## 📦 Major Upgrade Brief", "");
    for (const [label, value] of upgradeDetails) lines.push(`- **${label}:** ${plain(value)}`);
  }
  return { summary: lines.join("\n"), comments };
}

module.exports = { formatReview };
