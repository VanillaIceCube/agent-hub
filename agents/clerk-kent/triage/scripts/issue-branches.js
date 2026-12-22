"use strict";

const { TriageError } = require("../../../shared/core/scripts/github");
const { issueAt, issueKey, issueRef } = require("../../../shared/triage/scripts/issues");
const { bestBranch } = require("../../../shared/triage/scripts/find-issue-branch");
const { withFooter } = require("./feedback-tickets");
const { readIssue } = require("./issue-access");

async function recordBranch(report, issue) {
  if (issue.linkedBranches.totalCount) return;
  const branch = await bestBranch(issue, report.reader);
  if (!branch) return;

  // GitHub's branch mutation creates a ref. An existing ref can only be linked as a URL.
  const target = issueRef(issue);
  const url = `https://github.com/${target.repo}/tree/${branch.split("/").map(encodeURIComponent).join("/")}`;
  const footer = `*Verified [published working branch](${url}). Native Development link unavailable via API.*`;
  if (issue.body?.split("\n").includes(footer)) return;
  if (!report.feedback) {
    console.info(`Verified branch for ${issueKey(target)} at ${url}`);
    return;
  }
  const github = await report.access([target.repo], "write");
  const current = await readIssue(report, target, { github });
  if (!current || current.linkedBranches.totalCount) return;
  const body = withFooter(current.body ?? "", footer);
  if (body === current.body) return;
  await issueAt(github, target).update({ body });
  const confirmed = await readIssue(report, target, { github });
  if (!confirmed?.body?.split("\n").includes(footer)) throw new TriageError("Could not verify the Development URL.");
}

module.exports = { recordBranch };
