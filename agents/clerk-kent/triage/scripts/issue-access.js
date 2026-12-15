"use strict";

const { TriageError } = require("../../../shared/core/scripts/github");
const { owner, protectedLabel, repositories } = require("../../../shared/core/scripts/judeverse");
const { issueKey, issueRef } = require("../../../shared/triage/scripts/issues");
const { linkFields } = require("../../../shared/triage/scripts/links");

const appSlug = "clerk-kent-bookkeeper";
const clerkId = 365109135;
const clerkLogin = `${appSlug}[bot]`;
const allowed = repositories.map(slug => `${owner.toLowerCase()}/${slug}`);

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

function openIssue(issue) {
  if (!issue?.state || !Array.isArray(issue.labels) || issue.labels.some(label => !label?.name)) {
    throw new TriageError("Invalid issue response.");
  }
  return issue.state === "open" && !issue.pull_request && !issue.labels.some(protectedLabel);
}

function eligible(issue) {
  return issue?.repository?.visibility === "PUBLIC" && issue.state === "OPEN" &&
    !issue.labels.pageInfo.hasNextPage && !issue.labels.nodes.some(protectedLabel);
}

const issueDetails = `
  number title body state
  author { login }
  repository { nameWithOwner visibility }
  labels(first:100) { nodes { name } pageInfo { hasNextPage } }
`;

const evidence = `query FeedbackEvidence($owner:String!, $repo:String!, $n:Int!) {
  repository(owner:$owner, name:$repo) {
    issue(number:$n) {
      id
      ${issueDetails}
      parent { id number repository { nameWithOwner } }
      duplicateOf { number repository { nameWithOwner } }
      subIssues(first:100) { nodes { number repository { nameWithOwner } } }
      ${linkFields}
      linkedBranches(first:1) { totalCount }
    }
  }
}`;

function matchesSource(report, issue) {
  const id = issue.node_id ?? issue.id;
  return id === report.issue.node_id && (!report.feedback || feedbackId(issue) === report.reference);
}

async function readIssue(report, target, { github = report.reader, followDuplicates = false } = {}) {
  if (!allowed.includes(target.repo)) return null;
  const [owner, repo] = target.repo.split("/");
  const { repository } = await github.graphql(evidence, { owner, repo, n: target.number });
  const issue = repository?.issue;
  if (!eligible(issue) || issueKey(issueRef(issue)) !== issueKey(target)) return null;
  if (issue.duplicateOf && !followDuplicates) return null;
  if (issueKey(target) === issueKey(report.source) && !matchesSource(report, issue)) return null;
  return issue;
}

async function readSource(report) {
  const issue = await report.ticket.read();
  return openIssue(issue) && matchesSource(report, issue) ? issue : null;
}

async function findComment({ github, path }, marker) {
  for (let page = 1; ; page++) {
    const comments = await github.rest(`${path}/comments?per_page=100&page=${page}`);
    const match = comments.find(c => fromClerk(c) && c.body.startsWith(marker));
    if (match || comments.length < 100) return match;
  }
}

module.exports = {
  allowed, appSlug, clerkId, fromClerk, feedbackId, openIssue, eligible, issueDetails,
  readIssue, readSource, findComment,
};
