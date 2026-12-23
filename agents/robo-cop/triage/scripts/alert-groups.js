"use strict";

const { modelSettings, messageTexts } = require("../../../shared/core/scripts/openai");
const { readPrompts } = require("../../../shared/core/scripts/prompts");
const { alertRefsFromBody, managedFeedFromBody, normalizeAlertRefs } = require("./alert-tickets");

function buildAlertRequest(env, input) {
  if (!["true", "false"].includes(env.ENABLE_WEB_SEARCH)) throw new Error("Invalid web-search configuration.");
  const { system, task } = readPrompts("robo-cop", "triage", env.GITHUB_REPOSITORY);
  const body = {
    ...modelSettings(env.MODEL, env.REASONING_EFFORT),
    instructions: system + "\n\n" + task,
    input,
    max_output_tokens: 16000,
  };
  if (env.ENABLE_WEB_SEARCH === "true") {
    body.tools = [{ type: "web_search", search_context_size: "medium" }];
    body.tool_choice = "required";
  }
  return body;
}

function alertDraft(response) {
  if (response?.status !== "completed" || !Array.isArray(response.output)) {
    throw new Error("Incomplete alert grouping response.");
  }
  const content = messageTexts(response.output).join("\n");
  if (!content.trim()) throw new Error("RoboCop returned no alert draft.");
  parseDraft(content);
  return content;
}

// Check the draft before publishing action output and when reading it back from GitHub.
function parseDraft(draft) {
  let parsed;
  try {
    parsed = JSON.parse(draft);
  } catch {
    throw new Error("RoboCop returned invalid alert group JSON. No issues changed.");
  }
  if (!Array.isArray(parsed?.groups) || parsed.groups.length > 25) throw new Error("Invalid model group inventory; no issues changed.");
  return parsed.groups;
}

function groupsFromDraft(source, draft, core) {
  if (!source.alerts.length) return [];
  const { groups, recoveredRefs } = validateGroups(source, parseDraft(draft), { recoverOmissions: true });
  if (recoveredRefs.length) core.warning(`Recovered omitted alerts with source-linked groups: ${recoveredRefs.join(", ")}`);
  return groups;
}

function validateGroups(source, groups, { recoverOmissions = false } = {}) {
  if (!Array.isArray(source?.alerts) || !Array.isArray(groups)) throw new Error("Invalid alert/group inventory; no issues changed.");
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
  if (missing.length && !recoverOmissions) throw new Error(`Uncovered source alerts: ${missing.join(", ")}; no issues changed.`);
  for (const ref of missing) result.push({
    title: `Investigate security alert ${ref}`,
    summary: `The grouping draft omitted ${ref}. This deterministic recovery item retains its authoritative source link.`,
    recommendation: "Review the linked advisory or scanner finding and determine the repository-specific remediation. No fix or version has been inferred.",
    alert_refs: [ref],
  });
  return { groups: result, recoveredRefs: missing };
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

module.exports = { buildAlertRequest, alertDraft, groupsFromDraft, planReconciliation, validateGroups };
