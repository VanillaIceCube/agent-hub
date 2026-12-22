"use strict";

const { TriageError } = require("../../core/scripts/github");
const { owner, protectedLabel, repositories } = require("../../core/scripts/judeverse");
const { issueKey, issueRef } = require("./issues");
const { linkFields } = require("./links");

const allowed = repositories.map(slug => `${owner.toLowerCase()}/${slug}`);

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

const evidence = `query IssueEvidence($owner:String!, $repo:String!, $n:Int!) {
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

async function readIssueEvidence(github, target, { followDuplicates = false } = {}) {
  if (!allowed.includes(target.repo)) return null;
  const [owner, repo] = target.repo.split("/");
  const { repository } = await github.graphql(evidence, { owner, repo, n: target.number });
  const issue = repository?.issue;
  if (!eligible(issue) || issueKey(issueRef(issue)) !== issueKey(target)) return null;
  if (issue.duplicateOf && !followDuplicates) return null;
  return issue;
}

async function findComment({ github, path }, matches) {
  for (let page = 1; ; page++) {
    const comments = await github.rest(`${path}/comments?per_page=100&page=${page}`);
    const match = comments.find(matches);
    if (match || comments.length < 100) return match;
  }
}

module.exports = { allowed, openIssue, eligible, issueDetails, readIssueEvidence, findComment };
