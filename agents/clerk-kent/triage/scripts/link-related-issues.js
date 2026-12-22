"use strict";

const { attachIfMissing } = require("../../../shared/triage/scripts/parents");
const { linkedBothWays, linkIfMissing } = require("../../../shared/triage/scripts/links");
const { issueKey, issueRef } = require("../../../shared/triage/scripts/issues");
const { allowed } = require("../../../shared/triage/scripts/issue-reader");
const { readIssue } = require("./issue-access");
const { classify } = require("./classify-issue");
const { candidate, explicitLinks, limit } = require("../../../shared/triage/scripts/issue-candidates");
const { originalReport, recordParent, resolveParent } = require("./issue-parents");
const { finishParent } = require("./issue-planning");
const { recordBranch } = require("./issue-branches");

async function attach(report, parent, child) {
  if (child.parent) return child.parent.id === parent.id;
  const target = issueRef(child);
  const parentRef = issueRef(parent);
  const github = await report.access([target.repo, parentRef.repo], "write");
  const currentParent = await readIssue(report, parentRef, { github });
  if (currentParent?.id !== parent.id) return false;
  return attachIfMissing(github, parent.id, child.id, () => readIssue(report, target, { github }));
}

async function link(report, kind, first, second) {
  if (!first || !second || await linkedBothWays(report.reader, first, second, { kind })) return;
  const repos = [issueRef(first).repo, issueRef(second).repo];
  const github = await report.access(repos, "write");
  const reload = issue => readIssue(report, issueRef(issue), { github });
  const [left, right] = await Promise.all([reload(first), reload(second)]);
  if (left?.id !== first.id || right?.id !== second.id) return;
  await linkIfMissing(github, left, right, { kind, reload });
}

async function dependencies(report, members) {
  const seen = new Set();
  for (const [id, issue] of members) {
    for (const { kind, target } of explicitLinks(issue)) {
      const targetKey = issueKey(target);
      if (kind === "peer" || targetKey === id || !allowed.includes(target.repo)) continue;
      if (!report.shared && target.repo !== report.source.repo) continue;
      const pair = kind === "blocked" ? `${id} ${targetKey}` : `${targetKey} ${id}`;
      if (seen.has(pair)) continue;
      seen.add(pair);
      await report.step("link dependency", async () => {
        const other = members.get(targetKey) ?? await readIssue(report, target);
        if (kind === "blocked") await link(report, "blocked", issue, other);
        else await link(report, "blocked", other, issue);
      });
    }
  }
}

function eligibleSister(report, sisters, target) {
  if (!target || target.repo === report.ownerRepo) return false;
  if (issueKey(target) === issueKey(report.source) || sisters.has(issueKey(target))) return false;
  return target.repo === report.source.repo || !report.sharedRepos.includes(target.repo);
}

async function addSister(report, sisters, target) {
  if (!eligibleSister(report, sisters, target)) return;
  const issue = await readIssue(report, target);
  if (issue) sisters.set(issueKey(target), issue);
}

async function matchChildren(report, parent, sisters) {
  await addSister(report, sisters, originalReport(parent));
  // A common umbrella is insufficient evidence of the same change.
  const children = [];
  for (const child of parent.subIssues.nodes) {
    const target = issueRef(child);
    if (!eligibleSister(report, sisters, target)) continue;
    const current = await readIssue(report, target);
    if (current) children.push(current);
    if (children.length === limit) break;
  }
  if (!children.length) return;
  const choices = children.map(child => candidate(issueRef(child).repo, child));
  const match = await classify(report, choices, issueRef(parent).repo);
  for (const index of match.sisters) {
    const child = children[index - 1];
    sisters.set(issueKey(issueRef(child)), child);
  }
}

async function reconcile(report) {
  const source = await readIssue(report, report.source);
  if (!source) return;
  if (report.legacy) {
    // An older saved plan authorizes only its original parent.
    if (!report.selected || !allowed.includes(report.selected.repo)) return;
    if (source.parent && issueKey(issueRef(source.parent)) !== issueKey(report.selected)) return;
    report.reader = await report.access([report.source.repo, report.selected.repo]);
  }

  const sisters = new Map();
  const parent = await report.step("resolve parent", async () => {
    if (report.shared) {
      await addSister(report, sisters, report.selected);
      for (const [repo, number] of report.sisters) await addSister(report, sisters, { repo, number });
    }
    return resolveParent(report, source, sisters);
  });
  if (report.shared) {
    if (parent && parent !== source) await report.step("fill managed parent fields", () => finishParent(report, parent));
    if (parent) await report.step("match existing children", () => matchChildren(report, parent, sisters));
    const evidence = new Set([source, ...sisters.values()]);
    if (parent) evidence.add(parent);
    for (const issue of evidence) {
      for (const { kind, target } of explicitLinks(issue)) {
        if (kind === "peer") await report.step("read companion", () => addSister(report, sisters, target));
      }
    }
  }

  const members = new Map([[issueKey(report.source), source], ...sisters]);
  if (parent) {
    if (parent !== source) {
      await report.step("attach source", async () => {
        if (await attach(report, parent, source) && report.feedback) await recordParent(report, parent);
      });
    }
    for (const sister of sisters.values()) await report.step("attach sister", () => attach(report, parent, sister));
  }

  const peers = [...(parent === source ? sisters : members).values()];
  for (const [index, first] of peers.entries()) {
    for (const second of peers.slice(index + 1)) {
      if (issueRef(first).repo === issueRef(second).repo) continue;
      await report.step("link sister issues", () => link(report, "peer", first, second));
    }
  }
  if (report.legacy) return;
  if (parent) members.set(issueKey(issueRef(parent)), parent);
  await dependencies(report, members);
  for (const issue of members.values()) await report.step("check Development", () => recordBranch(report, issue));
}

module.exports = { reconcile };
