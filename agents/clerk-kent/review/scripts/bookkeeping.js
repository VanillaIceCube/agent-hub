"use strict";

const { createHash } = require("node:crypto");
const { pullRequestParams } = require("../../../shared/core/scripts/github");
const { owner, repositories, protectedLabel } = require("../../../shared/core/scripts/judeverse");
const { filtered, linkedIssues, reviewIssue, reviewIssueFields } = require("../../../shared/core/scripts/repository-evidence");
const { linkIfMissing } = require("../../../shared/triage/scripts/links");

const summaryStart = "<!-- clerk-kent:summary -->";
const summaryEnd = "<!-- /clerk-kent:summary -->";
const digest = text => createHash("sha256").update(text).digest("hex");
const issueRefFields = "number repository { nameWithOwner }";
const bookkeepingFields = `
  id state
  labels(first:100) { nodes { name } pageInfo { hasNextPage } }
  assignees(first:10) { nodes { login } }
  parent { ${issueRefFields} }
  relatesTo(first:20) { nodes { ${issueRefFields} } }
  blockedBy(first:20) { nodes { ${issueRefFields} } }
  linkedBranches(first:10) { nodes { ref { name } } }
`;
const issueDetailsQuery = `query($owner:String!, $repo:String!, $number:Int!) {
  repository(owner:$owner,name:$repo) {
    issue(number:$number) { ${reviewIssueFields} ${bookkeepingFields} }
  }
}`;

// Only explicit, standalone owner references and GitHub's native PR links
// select records. A model, example in a code block or incidental mention cannot.
function parseIssueReferences(body, repo) {
  const refs = [];
  let fence;
  for (const line of body.replace(/<!--[\s\S]*?(?:-->|$)/g, "").split(/\r?\n/)) {
    const delimiter = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (delimiter) {
      if (!fence) fence = delimiter;
      else if (delimiter.startsWith(fence)) fence = null;
      continue;
    }
    if (fence) continue;
    const match = /^(refs?|fixes|closes|resolves|related|blocked by):?\s+(?:VanillaIceCube\/([\w-]+))?#([1-9]\d*)\s*$/i.exec(line);
    if (!match) continue;
    const name = match[2]?.toLowerCase() || repo;
    const kind = match[1].toLowerCase();
    if (repositories.includes(name) && Number.isSafeInteger(Number(match[3]))) {
      refs.push({ repo: name, number: Number(match[3]), kind });
    }
  }
  return refs;
}

async function currentPR(github, context, reviewed) {
  const { data: pr } = await github.rest.pulls.get(pullRequestParams(context));
  const event = context.payload.pull_request;
  if (pr.head.sha !== event.head.sha || pr.base.sha !== event.base.sha ||
      pr.state !== "open" || pr.base.ref !== event.base.ref || pr.head.ref !== event.head.ref ||
      pr.user.login !== event.user.login || pr.draft !== event.draft) {
    throw new Error("PR records changed during review.");
  }
  if (reviewed && (pr.title !== reviewed.title || pr.body !== reviewed.body)) {
    throw new Error("PR text changed.");
  }
  return pr;
}

function writableIssue(issue) {
  return issue.state === "OPEN" && !issue.labels.pageInfo.hasNextPage &&
    !issue.labels.nodes.some(protectedLabel);
}

async function readRecords(github, context) {
  const pr = await currentPR(github, context);
  const body = pr.body || "";
  const writable = pr.user.login === owner && !pr.draft && pr.base.ref === "main";
  const records = { title: filtered(pr.title), description: filtered(body), writable, issues: [] };
  const linked = await linkedIssues(github, { ...context.repo, number: pr.number }, bookkeepingFields);
  const refs = new Map();
  for (const issue of linked) {
    const repo = issue.repository.nameWithOwner.split("/")[1];
    refs.set(repo + "#" + issue.number, { repo, number: issue.number, kind: "linked", issue });
  }
  for (const ref of parseIssueReferences(body, context.repo.repo)) {
    const key = ref.repo + "#" + ref.number;
    if (!refs.has(key)) refs.set(key, ref);
  }
  if (refs.size > 10) throw new Error("Too many linked issues for a complete review.");
  for (const { repo, number, kind, issue: native } of refs.values()) {
    const issue = native ?? (await github.graphql(issueDetailsQuery, { owner, repo, number })).repository?.issue;
    if (!issue || issue.repository.isPrivate !== false || issue.repository.nameWithOwner !== owner + "/" + repo ||
        issue.number !== number) throw new Error("Could not verify a referenced JudeVerse issue.");
    const eligible = writable && repo === context.repo.repo && writableIssue(issue);
    const relationship = ["related", "blocked by"].includes(kind);
    const { id, state, assignees, parent, relatesTo, blockedBy, linkedBranches } = issue;
    records.issues.push({
      ...reviewIssue(issue), id, state, kind, assignees, parent, relatesTo, blockedBy, linkedBranches,
      writable: eligible && !relationship, linkable: eligible && relationship,
    });
  }
  // Compare the live PR text across preparation and publication, including redacted spans.
  return { records, pr, linked: linked.map(reviewIssue), hash: digest(JSON.stringify([pr.title, body, records])) };
}

function withManagedSummary(body, summary) {
  if (!summary) return body;
  const block = summaryStart + "\n" + summary + "\n" + summaryEnd;
  if (!body.includes(summaryStart) && !body.includes(summaryEnd)) return [body, block].filter(Boolean).join("\n\n");
  if (body.split(summaryStart).length !== 2 || body.split(summaryEnd).length !== 2 || body.indexOf(summaryEnd) < body.indexOf(summaryStart)) {
    throw new Error("Ambiguous Clerk Kent summary markers.");
  }
  return body.slice(0, body.indexOf(summaryStart)) + block + body.slice(body.indexOf(summaryEnd) + summaryEnd.length);
}

// Check only the affected records after comment pagination or relationship lookups.
async function verifyWrite(github, context, pr, issues) {
  const ids = issues.map(issue => issue.id);
  const { nodes, repository } = await github.graphql(`query($ids:[ID!]!, $owner:String!, $repo:String!, $number:Int!) {
    nodes(ids:$ids) { ... on Issue {
      id number state repository { nameWithOwner isPrivate }
      labels(first:100) { nodes { name } pageInfo { hasNextPage } }
    } }
    repository(owner:$owner, name:$repo) { pullRequest(number:$number) {
      closingIssuesReferences(first:10) { nodes { id } }
    } }
  }`, { ...context.repo, number: pr.number, ids });
  const linked = repository.pullRequest.closingIssuesReferences.nodes;
  for (const issue of issues) {
    const live = nodes.find(node => node?.id === issue.id);
    if (!live || live.number !== issue.number || live.repository.nameWithOwner !== issue.repository ||
        live.repository.isPrivate !== false || !writableIssue(live) ||
        (issue.kind === "linked" && !linked.some(item => item.id === issue.id))) {
      throw new Error("Issue eligibility changed.");
    }
  }
  await currentPR(github, context, pr);
}

async function updateProgress({ github, context, login }, issue, update, verify) {
  const pr = context.payload.pull_request;
  const target = { ...context.repo, issue_number: issue.number };
  const key = `<!-- clerk-kent:progress:${pr.number} -->`;
  const api = github.rest.issues;
  const comments = await github.paginate(api.listComments, { ...target, per_page: 100 });
  const matches = comments.filter(item => item.user.login === login && item.body.startsWith(key));
  if (matches.length > 1) throw new Error("Multiple Clerk Kent progress records.");
  const [previous] = matches;
  const base = "https://github.com/" + pr.head.repo.full_name;
  const branch = pr.head.ref.split("/").map(encodeURIComponent).join("/");
  const body = [key, "### 📰 Implementation Progress", update,
    `[PR #${pr.number}](${base}/pull/${pr.number}) · [Working branch](${base}/tree/${branch}) · [Reviewed revision](${base}/commit/${pr.head.sha})`,
  ].join("\n\n");
  if (previous?.body === body) return false;
  let id = previous?.id;
  if (previous) {
    const { data } = await api.getComment({ ...context.repo, comment_id: id });
    if (data.body !== previous.body || data.user.login !== login) throw new Error("Progress record changed.");
  }
  await verify();
  if (previous) {
    await api.updateComment({ ...context.repo, comment_id: id, body });
  } else {
    id = (await api.createComment({ ...target, body })).data.id;
  }
  const { data } = await api.getComment({ ...context.repo, comment_id: id });
  if (data.body !== body || data.user.login !== login) throw new Error("Could not verify the progress update.");
  return true;
}

async function updateRecords(client, progress = { receipts: [] }) {
  const { github, context, plan, hash, syncReviewLane } = client;
  const { receipts } = progress;
  progress.step = "checking the reviewed records";
  const { records, pr, hash: liveHash } = await readRecords(github, context);
  if (!hash || liveHash !== hash) throw new Error("Reviewed issue or pull request evidence changed.");
  const writableIssues = records.issues.filter(issue => issue.writable);
  if ((!records.writable && (plan.title || plan.summary)) ||
      plan.progress.some(item => !writableIssues.some(issue => issue.number === item.issue))) {
    throw new Error("Unverified bookkeeping target.");
  }
  if (!records.writable) return [];

  const body = withManagedSummary(pr.body || "", plan.summary);
  if (body.length > 65536) throw new Error("PR description exceeds the GitHub limit.");
  const verified = [];
  function record(change) {
    verified.push(change);
    receipts[0] = "Verified " + verified.join(", ") + ".";
  }
  for (const issue of writableIssues) {
    const verify = () => verifyWrite(github, context, pr, [issue]);
    const entry = plan.progress.find(item => item.issue === issue.number);
    progress.step = "updating progress on #" + issue.number;
    if (entry && await updateProgress(client, issue, entry.update, verify)) record("progress on #" + issue.number);
    progress.step = "syncing the project lane for #" + issue.number;
    if (await syncReviewLane(issue.id, verify)) record("project lane for #" + issue.number);
  }
  // A relationship must name one unambiguous source.
  if (writableIssues.length === 1) {
    const [source] = writableIssues;
    for (const peer of records.issues) {
      if (!peer.linkable) continue;
      progress.step = "linking #" + source.number + " and #" + peer.number;
      const kind = peer.kind === "related" ? "peer" : "blocked";
      const beforeWrite = () => verifyWrite(github, context, pr, [source, peer]);
      if (await linkIfMissing(github, { id: source.id }, { id: peer.id }, { kind, beforeWrite })) record("link to #" + peer.number);
    }
  }

  // A replacement title must never discard an owner’s ticket reference.
  const title = /#\d+|https?:\/\//i.test(pr.title) ? pr.title : plan.title || pr.title;
  if (title === pr.title && body === (pr.body || "")) return receipts;
  progress.step = "updating the pull request";
  const api = github.rest.pulls;
  const target = pullRequestParams(context);
  await currentPR(github, context, pr);
  const patch = {};
  if (title !== pr.title) patch.title = title;
  if (body !== (pr.body || "")) patch.body = body;
  await api.update({ ...target, ...patch });
  const { data: saved } = await api.get(target);
  if (saved.title !== title || (saved.body || "") !== body || saved.head.sha !== pr.head.sha) {
    throw new Error("Could not verify the pull request update.");
  }
  receipts[1] = "Verified changes to the " + Object.keys(patch).join(" and ") + ".";
  return receipts;
}

module.exports = { readRecords, updateRecords };
