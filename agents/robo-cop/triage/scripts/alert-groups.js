"use strict";

const { alertRefsFromBody, managedFeedFromBody, normalizeAlertRefs } = require("./alert-tickets");

const { createHash } = require("node:crypto");
const maxGroups = 25;

function inventoryDigest(source) {
  return createHash("sha256").update(JSON.stringify(source)).digest("hex");
}

function validatePartition(records, candidate) {
  const known = new Set(records.map(item => item.index));
  if (!Array.isArray(candidate?.groups) || Object.keys(candidate).length !== 1 ||
      !candidate.groups.length || candidate.groups.length > maxGroups ||
      candidate.groups.some(group => !Array.isArray(group) || !group.length || group.some(n => !known.delete(n))) ||
      known.size) throw new Error("Expected each alert index exactly once");
}

// Never upload scanner payloads, identifiers, paths or remediation prose.
// Only equality within each column is relevant to the grouping decision.
function anonymize(source) {
  const columns = [new Map(), new Map(), new Map()];
  function token(column, value) {
    const values = columns[column];
    if (!values.has(value)) values.set(value, values.size + 1);
    return values.get(value);
  }
  const records = source.alerts.map((item, i) => ({
    index: i + 1, cause: token(0, item.ghsa || item.rule),
    component: token(1, item.package || item.rule), location: token(2, item.manifest || item.location),
  }));
  return { records, inventory: inventoryDigest(source) };
}

function restoreGroups(source, { evidence, plan }) {
  if (evidence.inventory !== inventoryDigest(source)) throw new Error("Alert inventory changed");
  validatePartition(evidence.records, plan);
  const groups = plan.groups.map(indices => {
    const items = indices.map(index => source.alerts[index - 1]);
    const components = [...new Set(items.map(item => item.package || item.rule))];
    const label = components.join(", ").replace(/[\r\n]/g, " ").slice(0, 84);
    return { title: "Resolve " + source.feed + " alerts for " + label,
      summary: "Investigate " + items.length + " linked finding(s) affecting " + label + ".",
      recommendation: source.feed === "codeql" ? "Review the reported data flow and rerun CodeQL after correction."
        : "Check each linked advisory, update the affected dependency and verify the resulting lockfile and tests.",
      alert_refs: items.map(item => item.ref) };
  });
  return JSON.stringify({ groups });
}

function groupsFromDraft(source, draft) {
  if (!source.alerts.length) return [];
  return validateGroups(source, JSON.parse(draft)?.groups);
}

function validateGroups(source, groups) {
  if (!Array.isArray(source?.alerts) || !Array.isArray(groups) || groups.length > maxGroups) throw new Error("Invalid alert/group inventory; no issues changed.");
  const known = new Set();
  for (const alert of source.alerts) {
    if (!/^(dependabot|code-scanning):\d+$/.test(alert?.ref) || known.has(alert.ref)) throw new Error("Invalid or duplicate source alert ref; no issues changed.");
    known.add(alert.ref);
  }
  const seen = new Set();
  const text = (value, max) => typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;
  const result = groups.map(group => {
    if (!text(group?.title, 120) || !text(group.summary, 2000) || !text(group.recommendation, 1000) ||
        !Array.isArray(group.alert_refs) || !group.alert_refs.length) {
      throw new Error("Invalid group schema; no issues changed.");
    }
    for (const ref of group.alert_refs) {
      if (!known.has(ref) || seen.has(ref)) throw new Error(`Unknown or duplicate grouped alert ${ref}; no issues changed.`);
      seen.add(ref);
    }
    return { ...group, alert_refs: [...group.alert_refs].sort() };
  });
  const missing = [...known].filter(ref => !seen.has(ref)).sort();
  if (missing.length) throw new Error(`Uncovered source alerts: ${missing.join(", ")}; no issues changed.`);
  return result;
}

function planReconciliation({ feed, groups, issues, repo }) {
  const normalizedGroups = groups.map(group => {
    const refs = normalizeAlertRefs(group.alert_refs);
    return { ...group, alert_refs: refs, key: refs.join("|") };
  }).sort((a, b) => a.key.localeCompare(b.key));
  const managed = issues
    .filter(issue => !issue.pull_request && Number.isInteger(issue.number) && managedFeedFromBody(issue.body, repo) === feed)
    .map(issue => ({ ...issue, alert_refs: alertRefsFromBody(issue.body) }))
    .sort((a, b) => a.number - b.number);

  // Keep exact matches first. For a split or merge, prefer the longest overlap,
  // then the highest fraction of the issue covered, then the oldest issue.
  const assignments = new Map();
  const used = new Set();
  for (const group of normalizedGroups) {
    const exact = managed.find(issue => !used.has(issue.number) && issue.alert_refs.join("|") === group.key);
    if (exact) {
      assignments.set(group.key, exact);
      used.add(exact.number);
    }
  }

  const candidates = new Map();
  const remaining = managed.filter(issue => !used.has(issue.number));
  for (const group of normalizedGroups) {
    if (assignments.has(group.key)) continue;
    const refs = new Set(group.alert_refs);
    const matches = remaining.map(issue => ({
      issue,
      overlap: issue.alert_refs.filter(ref => refs.has(ref)).length,
    })).filter(entry => entry.overlap > 0);
    matches.sort((a, b) => b.overlap - a.overlap ||
      a.issue.alert_refs.length - b.issue.alert_refs.length || a.issue.number - b.issue.number);
    candidates.set(group.key, matches);
  }

  // Move a previous match only when it has another candidate. Each ticket
  // can cover one group, even when several groups share the same best match.
  const issueToGroup = new Map();
  function assign(key, seen) {
    for (const { issue } of candidates.get(key)) {
      if (seen.has(issue.number)) continue;
      seen.add(issue.number);
      const previous = issueToGroup.get(issue.number);
      if (previous && !assign(previous, seen)) continue;
      issueToGroup.set(issue.number, key);
      assignments.set(key, issue);
      return true;
    }
    return false;
  }
  for (const key of candidates.keys()) assign(key, new Set());

  return {
    assignments: normalizedGroups.map(group => ({ group, existingIssue: assignments.get(group.key) ?? null })),
    staleIssues: managed.filter(issue => !used.has(issue.number) && !issueToGroup.has(issue.number)),
  };
}

module.exports = { anonymize, restoreGroups, validatePartition, groupsFromDraft, planReconciliation, validateGroups };
