"use strict";

const { TriageError } = require("../../../shared/core/scripts/github");
const { issueAt, issueDefaults, issueKey, issueRef, restoreBacklog } = require("../../../shared/triage/scripts/issues");
const { allowed, openIssue } = require("../../../shared/triage/scripts/issue-reader");
const { fromClerk, readIssue, readSource } = require("./issue-access");
const { classify } = require("./classify-issue");
const { parentMarker, quote, splitBody, withFooter } = require("./feedback-tickets");
const { candidate, limit, references, terms } = require("../../../shared/triage/scripts/issue-candidates");

function marker(reference) {
  return `${parentMarker}${reference} -->`;
}

function matchesReport(issue, reference) {
  return fromClerk(issue) && issue.body?.trimEnd().endsWith(marker(reference));
}

function managed(issue, reference) {
  return openIssue(issue) && matchesReport(issue, reference);
}

function sharedParent(issue) {
  if (!fromClerk(issue)) return false;
  const { footer } = splitBody(issue.body ?? "");
  return footer.startsWith(parentMarker) && /^[a-f0-9-]{36} -->$/.test(footer.slice(parentMarker.length));
}

function originalReport(parent) {
  if (!sharedParent(parent)) return;
  const line = parent.body.split("\n").find(text => text.startsWith("Original report "));
  if (line) return references(line)[0];
}

async function canonical(report, target) {
  const seen = new Set([issueKey(report.source)]);
  while (!seen.has(issueKey(target)) && seen.size <= 8) {
    seen.add(issueKey(target));
    const issue = await readIssue(report, target, { followDuplicates: true });
    if (!issue) return null;
    if (issue.duplicateOf) target = issueRef(issue.duplicateOf);
    else if (target.repo === report.ownerRepo || report.legacy) return issue;
    else if (issue.parent && report.shared) target = issueRef(issue.parent);
    else return null;
  }
  return null;
}

async function recentIssues(github, repo, since) {
  const recent = [];
  for (let page = 1; page <= 10; page++) {
    const items = await github.rest(`repos/${repo}/issues?state=all&sort=created&direction=desc&per_page=100&page=${page}`);
    for (const item of items) {
      if (Date.parse(item.created_at) < since) return recent;
      if (!item.pull_request) recent.push(item);
    }
    if (items.length < 100) return recent;
  }
  throw new TriageError("Could not check all recent issues before creating a parent.");
}

async function matchingParent(report, recent, since) {
  const { ownerRepo, sharedRepos, source, plan, reader } = report;
  const candidates = recent.filter(item => openIssue(item) && (ownerRepo !== source.repo || item.number !== source.number))
    .map(item => candidate(ownerRepo, item));

  // Two apps can initially pick different owners for the same shared work.
  for (const repo of sharedRepos) {
    if (repo === ownerRepo) continue;
    try {
      for (const item of await recentIssues(reader, repo, since)) {
        if (!item.body?.includes(parentMarker)) continue;
        const issue = await readIssue(report, { repo, number: item.number });
        if (issue && sharedParent(issue)) candidates.push(candidate(repo, issue));
      }
    } catch (error) {
      if (![401, 403, 404].includes(error.status)) throw error;
      console.warn(`Could not check recent shared parents in ${repo}.`);
    }
  }
  if (!candidates.length) return null;
  const words = new Set(terms(plan.title));
  const overlap = item => terms(item.title).filter(word => words.has(word)).length;
  const best = candidates.sort((a, b) => overlap(b) - overlap(a)).slice(0, limit);
  const decision = await classify(report, best, ownerRepo);
  const selected = best[decision.parent - 1];
  if (!selected || (selected.repo !== ownerRepo && selected.repo !== `${report.owner}/${decision.owner}`)) return null;
  return readIssue(report, selected);
}

async function createOrRecover(report) {
  const { source, plan, ownerRepo: repo, reference } = report;
  const writer = await report.access([repo], "write");
  const since = Date.parse(report.issue.created_at) - 86_400_000;
  if (!Number.isFinite(since)) throw new TriageError("Missing source creation date.");
  // A direct listing finds a successful POST before search has indexed it, even if the issue was closed.
  const recent = await recentIssues(writer, repo, since);
  const previous = recent.find(item => matchesReport(item, reference));
  if (previous) return readIssue(report, { repo, number: previous.number });
  const match = await matchingParent(report, recent, since);
  if (match) return match;

  const body = [
    "## Shared outcome", quote(plan.summary.trim()),
    "## Verification", quote(plan.verification.trim()),
    `Original report https://github.com/${source.repo}/issues/${source.number}`,
    marker(reference),
  ].join("\n\n");
  const created = await writer.rest(`repos/${repo}/issues`, {
    title: plan.title, body, ...issueDefaults({ type: plan.type, owner: report.owner, lane: "Backlog" }),
  });
  if (!Number.isSafeInteger(created?.number) || created.number < 1) throw new TriageError("Missing parent number.");
  const target = { repo, number: created.number };
  await restoreBacklog(created, issueAt(writer, target), openIssue);
  const parent = await readIssue(report, target);
  if (!parent) throw new TriageError("Could not confirm the new parent.");
  return parent;
}

async function recordParent(report, parent) {
  const current = await readSource(report);
  if (!current) return;
  const repo = parent.repository.nameWithOwner;
  const label = `${repo.split("/")[1]}#${parent.number}`;
  const body = withFooter(current.body, `*Child of [${label}](https://github.com/${repo}/issues/${parent.number})*`);
  if (body !== current.body) await report.ticket.update({ body });
}

async function resolveParent(report, source, sisters) {
  // A manual parent takes precedence, including one we cannot read.
  if (source.parent) {
    const selected = issueRef(source.parent);
    const parent = await readIssue(report, selected);
    if (!parent || report.legacy || selected.repo === report.ownerRepo) return parent;
    if (report.shared && report.sharedRepos.includes(selected.repo) && sharedParent(parent)) return parent;
    return null;
  }
  if (report.selected && !sisters.has(issueKey(report.selected))) {
    const parent = await canonical(report, report.selected);
    if (parent) return parent;
  }
  if (!report.shared || !allowed.includes(report.ownerRepo)) return null;
  for (const sister of sisters.values()) {
    if (!sister.parent) continue;
    const parent = await canonical(report, issueRef(sister.parent));
    if (parent) return parent;
  }
  if (!report.feedback && report.source.repo === report.ownerRepo) return source;
  return createOrRecover(report);
}

module.exports = { marker, managed, sharedParent, originalReport, resolveParent, recordParent };
