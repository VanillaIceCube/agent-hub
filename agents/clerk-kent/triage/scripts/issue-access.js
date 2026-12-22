"use strict";

const { issueKey } = require("../../../shared/triage/scripts/issues");
const { openIssue, readIssueEvidence } = require("../../../shared/triage/scripts/issue-reader");

const appSlug = "clerk-kent-bookkeeper";
const clerkId = 365109135;
const clerkLogin = `${appSlug}[bot]`;

// REST includes the [bot] suffix. GraphQL can return the bare App slug.
function fromClerk(item) {
  if (Object.hasOwn(item, "user")) return item.user?.login === clerkLogin;
  return item.author?.login?.replace(/\[bot\]$/, "") === appSlug;
}

function feedbackId(issue) {
  if (!fromClerk(issue)) return null;
  const labels = issue.labels.nodes ?? issue.labels;
  if (!labels.some(label => label.name.toLowerCase() === "user-feedback")) return null;
  return issue.body?.match(/<!-- public-feedback:([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}) -->$/)?.[1];
}

function matchesSource(report, issue) {
  const id = issue.node_id ?? issue.id;
  return id === report.issue.node_id && (!report.feedback || feedbackId(issue) === report.reference);
}

async function readIssue(report, target, { github = report.reader, followDuplicates = false } = {}) {
  const issue = await readIssueEvidence(github, target, { followDuplicates });
  if (!issue || (issueKey(target) === issueKey(report.source) && !matchesSource(report, issue))) return null;
  return issue;
}

async function readSource(report) {
  const issue = await report.ticket.read();
  return openIssue(issue) && matchesSource(report, issue) ? issue : null;
}

module.exports = { appSlug, clerkId, fromClerk, feedbackId, readIssue, readSource };
