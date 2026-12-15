"use strict";

const { loadIssueFields, missingFields } = require("../../../shared/triage/scripts/fields");

function domainForPath(path) {
  const normalized = path.replaceAll("\\", "/").replace(/^(?:\.\/|\/)+/, "").toLowerCase();
  const root = normalized.split("/")[0];
  if (root === "frontend") return "Frontend";
  if (root === "backend") return "Backend";

  const cloudDirectories = [".github", "deploy", "gateway", "infra", "infrastructure", "terraform", "k8s"];
  const cloudFile = /^(?:dockerfile(?:\..*)?|docker-compose.*|compose\..*|nginx\.conf)$/;
  if (cloudDirectories.includes(root) || cloudFile.test(root)) return "Cloud";
  return null;
}

function domainForDependency(ecosystem, path, infrastructure) {
  if (["actions", "github-actions", "docker"].includes(ecosystem)) return "Cloud";
  // Infrastructure uses Node and Python for tooling, so neither identifies an app component.
  if (infrastructure) return null;

  if (ecosystem === "npm" || /^package(?:-lock)?\.json$/i.test(path)) return "Frontend";
  if (ecosystem === "pip" || ecosystem === "uv") return "Backend";
  return null;
}

function alertDomain(alerts, repo) {
  const infrastructure = repo === "infrastructure";
  // A stable sort keeps the repository's preferred domain first when all scores tie.
  const domains = infrastructure ? ["Cloud", "Backend", "Frontend"] : ["Backend", "Frontend", "Cloud"];
  const scores = Object.fromEntries(domains.map(domain => [domain, { paths: 0, severity: 0, hints: 0 }]));
  // CodeQL supplies a rule level when a security severity is unavailable.
  const severityRank = {
    low: 1, medium: 2, high: 3, critical: 4,
    note: 1, warning: 2, error: 3,
  };

  for (const alert of alerts) {
    const path = alert.location || alert.manifest || "";
    const pathDomain = domainForPath(path);
    const domain = pathDomain ?? domainForDependency(alert.ecosystem, path, infrastructure);
    if (!domain) continue;

    const score = scores[domain];
    if (pathDomain) score.paths++;
    else score.hints++;
    score.severity = Math.max(score.severity, severityRank[alert.severity] ?? 0);
  }

  domains.sort((left, right) => {
    const a = scores[left];
    const b = scores[right];
    if (a.paths !== b.paths) return b.paths - a.paths;
    if (a.severity !== b.severity) return b.severity - a.severity;
    return b.hints - a.hints;
  });
  return domains[0];
}

function alertPriority(feed, alerts) {
  const severities = new Set(alerts.map(alert => alert.severity));
  if (severities.has("critical")) return { level: "P0", urgent: true };
  if (severities.has("high") || severities.has("unknown")) return { level: "P1", urgent: true };
  return { level: feed === "vulnerability" ? "P2" : "P1", urgent: false };
}

const alertIssueType = "Bug";

function loadIssuePlanning(github, repo) {
  return loadIssueFields(github, repo, {
    type: alertIssueType,
    required: {
      Domain: ["Frontend", "Backend", "Cloud"],
      Priority: ["P0", "P1", "P2"],
      Size: ["M"],
    },
  });
}

async function updateAlertFields(values, fields, { feed, alerts, repo }) {
  const { level, urgent } = alertPriority(feed, alerts);
  const defaults = { Domain: alertDomain(alerts, repo), Priority: level, Size: "M" };
  const current = await values.read();
  const changes = missingFields(fields, current, defaults);

  // Only an urgent alert can raise a recognized manual priority.
  const priority = current.get(fields.Priority.id);
  if (urgent && /^P[0-3]$/.test(priority) && priority > defaults.Priority) {
    changes.push({ field_id: fields.Priority.id, value: defaults.Priority });
  }
  await values.write(changes);
}

module.exports = { alertIssueType, alertDomain, alertPriority, loadIssuePlanning, updateAlertFields };
