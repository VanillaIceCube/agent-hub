"use strict";

const crypto = require("node:crypto");
const { commentMarkerPrefix } = require("../../../shared/core/scripts/judeverse");

const MANAGED_MARKER_PATTERN = /<!--\s*([\w.-]+)-security-alert:([a-z0-9-]+):[a-f0-9]{20}\s*-->/g;
const SOURCE_REF_PATTERN = /^\s*-\s+\[([a-z][a-z0-9-]*:\d+)\]\([^)]+\)/gm;

function normalizeAlertRefs(refs) {
  const valid = (Array.isArray(refs) ? refs : []).filter(ref => typeof ref === "string" && ref.trim());
  return [...new Set(valid.map(ref => ref.trim()))].sort();
}

function markerFor(feed, refs, repo) {
  const signature = crypto
    .createHash("sha256")
    .update(`${feed}:${normalizeAlertRefs(refs).join("|")}`)
    .digest("hex")
    .slice(0, 20);
  return `<!-- ${commentMarkerPrefix(repo)}-security-alert:${feed}:${signature} -->`;
}

function managedFeedFromBody(body, repo) {
  if (typeof body !== "string") return null;
  const prefix = commentMarkerPrefix(repo);
  for (const [, name, feed] of body.matchAll(MANAGED_MARKER_PATTERN)) {
    if (name === prefix) return feed;
  }
  return null;
}

function alertRefsFromBody(body) {
  if (typeof body !== "string") return [];
  const refs = [];
  for (const match of body.matchAll(SOURCE_REF_PATTERN)) refs.push(match[1]);
  return normalizeAlertRefs(refs);
}

function buildIssueBody(feed, group, alertByRef, repo) {
  const sources = group.alert_refs
    .map((ref) => {
      const alert = alertByRef.get(ref);
      if (!alert) throw new Error(`Missing source alert details for ${ref}.`);
      const detail = `${alert.package || alert.rule} (${alert.severity})`;
      return `- [${ref}](${alert.url}) — ${detail}`;
    })
    .join("\n");
  return [
    markerFor(feed, group.alert_refs, repo),
    "## Security alert group",
    "",
    group.summary,
    "",
    "## Recommended next step",
    "",
    group.recommendation,
    "",
    "## Source alerts",
    "",
    sources,
    "",
    "_This issue is managed by the daily security-alert aggregation workflow._",
  ].join("\n");
}

function withLifecycleNote(body, note, repo) {
  const marker = `<!-- ${commentMarkerPrefix(repo)}-security-alert-lifecycle -->`;
  const separator = `\n\n---\n\n${marker}`;
  return String(body ?? "").split(separator)[0].trimEnd() + separator + "\n" + note;
}

module.exports = {
  alertRefsFromBody, buildIssueBody, managedFeedFromBody, markerFor, normalizeAlertRefs, withLifecycleNote,
};
