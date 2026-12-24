"use strict";

const { TriageError } = require("../../core/scripts/github");

const linkPage = "{ nodes { id } pageInfo { hasNextPage endCursor } }";
const linkFields = `
  relatesTo(first:100) ${linkPage}
  blockedBy(first:100) ${linkPage}
  blocking(first:100) ${linkPage}
`;

async function hasLink(github, issue, field, peerId, allowClosed = false) {
  // Clerk Kent already reads the first page with the issue. RoboCop starts with the ID.
  let page = issue[field];
  let after = null;
  for (;;) {
    if (!page) {
      const { node } = await github.graphql(
        `query RelatedIssues($id: ID!, $after: String) {
          node(id: $id) { ... on Issue {
            state
            ${field}(first: 100, after: $after) ${linkPage}
          } }
        }`, { id: issue.id, after },
      );
      const eligible = node?.state === "OPEN" || (allowClosed && node?.state === "CLOSED");
      if (!eligible || !node[field]) throw new TriageError(`Cannot verify open issue ${issue.id}.`);
      page = node[field];
    }
    if (page.nodes.some(node => node?.id === peerId)) return true;
    if (!page.pageInfo.hasNextPage) return false;
    const cursor = page.pageInfo.endCursor;
    if (!cursor || cursor === after) throw new TriageError("Incomplete related issues.");
    after = cursor;
    page = null;
  }
}

async function linkedBothWays(github, left, right, { kind = "peer", allowClosedTarget = false } = {}) {
  const [from, to] = kind === "blocked" ? ["blockedBy", "blocking"] : ["relatesTo", "relatesTo"];
  const [forward, reverse] = await Promise.all([
    hasLink(github, left, from, right.id),
    hasLink(github, right, to, left.id, allowClosedTarget),
  ]);
  return forward && reverse;
}

// Recheck with the writer in case another run linked the same pair after discovery.
async function linkIfMissing(github, left, right, options = {}) {
  const { kind = "peer", reload, label } = options;
  if (left.id === right.id || await linkedBothWays(github, left, right, options)) return false;
  await options.beforeWrite?.();
  if (kind === "peer") {
    await github.graphql(
      `mutation($issueId: ID!, $relatedIssueId: ID!) {
        addRelatesTo(input: {issueId: $issueId, relatedIssueId: $relatedIssueId}) { issue { id } }
      }`,
      { issueId: left.id, relatedIssueId: right.id },
    );
  } else if (kind === "blocked") {
    await github.graphql(
      `mutation($first:ID!, $second:ID!) {
        addBlockedBy(input:{issueId:$first,blockingIssueId:$second}) { issue { id } }
      }`, { first: left.id, second: right.id },
    );
  } else {
    throw new TriageError("Unknown issue relationship.");
  }
  // Never verify a mutation against the pages fetched before it.
  const [first, second] = reload
    ? await Promise.all([reload(left), reload(right)])
    : [{ id: left.id }, { id: right.id }];
  const unchanged = first?.id === left.id && second?.id === right.id;
  if (!unchanged || !await linkedBothWays(github, first, second, options)) {
    const pair = label ?? `${left.id} and ${right.id}`;
    const relationship = kind === "peer" ? "sister link" : "dependency";
    throw new TriageError(`Unverified ${relationship} between ${pair}.`);
  }
  return true;
}

module.exports = { linkFields, linkedBothWays, linkIfMissing };
