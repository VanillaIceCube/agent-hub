"use strict";

const { markerFor } = require("../../triage/scripts/alert-tickets");

const feed = "vulnerability";

function group(refs, title = refs.join(" + ")) {
  return {
    title,
    summary: `Summary for ${refs.join(", ")}`,
    recommendation: "Apply the vendor fix and verify the affected path.",
    alert_refs: refs,
  };
}

function issue(number, refs, issueFeed = feed) {
  const sourceLines = refs
    .map(
      (ref) =>
        `- [${ref}](https://github.com/example/repo/security/dependabot/${ref.split(":")[1]}) — package (medium)`,
    )
    .join("\n");
  return {
    number,
    node_id: `ISSUE_${number}`,
    body: [
      markerFor(issueFeed, refs, "fullstack-template"),
      "## Source alerts",
      "",
      sourceLines,
      "",
      "_This issue is managed by the daily security-alert aggregation workflow._",
    ].join("\n"),
  };
}

module.exports = { feed, group, issue };
