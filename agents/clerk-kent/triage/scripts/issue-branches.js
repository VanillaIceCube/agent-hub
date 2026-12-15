"use strict";

const { request, TriageError } = require("../../../shared/core/scripts/github");
const { issueAt, issueKey, issuePath, issueRef } = require("../../../shared/triage/scripts/issues");
const { withFooter } = require("./feedback-tickets");
const { readIssue } = require("./issue-access");

async function publicPullRequests(issue, reader) {
  const target = issueRef(issue);
  const { repo } = target;
  const events = await reader.rest(`${issuePath(target)}/timeline?per_page=100`);
  const pulls = [];
  for (const event of events) {
    const item = event.source?.issue;
    if (event.event !== "cross-referenced" || !item?.pull_request || !Number.isSafeInteger(item.number) ||
        item.repository_url?.toLowerCase() !== `https://api.github.com/repos/${repo}`) continue;
    try {
      const pr = await request(`repos/${repo}/pulls/${item.number}`);
      pulls.push({ source: {
        title: pr.title,
        body: pr.body ?? "",
        headRefName: pr.head.ref,
        headRepository: { nameWithOwner: pr.head.repo?.full_name, visibility: pr.head.repo?.visibility?.toUpperCase() },
        baseRepository: { nameWithOwner: pr.base.repo?.full_name },
      } });
    } catch (error) {
      if (error.status !== 404) throw error;
    }
  }
  return pulls;
}

async function pullRequests(issue, reader) {
  try {
    const { node } = await reader.graphql(
      `query FeedbackDevelopment($id:ID!) {
        node(id:$id) { ... on Issue {
          timelineItems(first:100,itemTypes:[CROSS_REFERENCED_EVENT]) {
            nodes { ... on CrossReferencedEvent {
              willCloseTarget
              source { ... on PullRequest {
                title body headRefName
                headRepository { nameWithOwner visibility }
                baseRepository { nameWithOwner }
              } }
            } }
          }
        } }
      }`, { id: issue.id },
    );
    return node?.timelineItems?.nodes ?? [];
  } catch (error) {
    if (![403, 404].includes(error.status)) throw error;
    return publicPullRequests(issue, reader);
  }
}

async function published(repo, branch, reader) {
  const [owner, name] = repo.split("/");
  try {
    const { repository } = await reader.graphql(
      `query FeedbackRef($owner:String!, $repo:String!, $ref:String!) {
        repository(owner:$owner,name:$repo){ref(qualifiedName:$ref){name}}
      }`, { owner, repo: name, ref: `refs/heads/${branch}` },
    );
    if (repository?.ref) return repository.ref.name === branch;
  } catch (error) {
    if (![403, 404].includes(error.status)) throw error;
  }
  // The Issues installation might lack Contents access. Verify the public branch without a token.
  try {
    const branchInfo = await request(`repos/${repo}/branches/${encodeURIComponent(branch)}`);
    return branchInfo.name === branch;
  } catch (error) {
    if (error.status === 404) return false;
    throw error;
  }
}

async function bestBranch(issue, reader) {
  const { repo, number } = issueRef(issue);
  const implementation = new RegExp(
    `\\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?|refs?|implement[sd]?)\\s+(?:${repo}#|#|https://github\\.com/${repo}/issues/)${number}(?!\\d)`, "i",
  );
  const closing = new Set();
  const referenced = new Set();
  for (const { source: pr, willCloseTarget } of await pullRequests(issue, reader)) {
    if (!pr?.headRefName || pr.headRepository?.visibility !== "PUBLIC" ||
        pr.headRepository.nameWithOwner?.toLowerCase() !== repo ||
        pr.baseRepository?.nameWithOwner?.toLowerCase() !== repo) continue;
    if (willCloseTarget) closing.add(pr.headRefName);
    else if (implementation.test(`${pr.title}\n${pr.body}`)) referenced.add(pr.headRefName);
  }

  if (issue.author?.login.toLowerCase() === repo.split("/")[0]) {
    const link = new RegExp(`\\bPublished branch\\]\\(https://github\\.com/${repo}/tree/([^\\s)]+)\\)`, "gi");
    for (const match of (issue.body ?? "").matchAll(link)) {
      try {
        referenced.add(decodeURIComponent(match[1]));
      } catch {
        // Ignore malformed URLs in free-form issue text.
      }
    }
  }
  for (const candidates of [closing, referenced.difference(closing)]) {
    const matches = [];
    for (const name of candidates) {
      if (await published(repo, name, reader)) matches.push(name);
    }
    if (matches.length) return matches.length === 1 ? matches[0] : null;
  }
  return null;
}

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

module.exports = { bestBranch, recordBranch };
