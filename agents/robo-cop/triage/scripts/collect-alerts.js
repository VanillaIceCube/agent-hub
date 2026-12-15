"use strict";

const alertFeeds = new Set(["codeql", "vulnerability", "malware"]);

function validateFeed(feed) {
  if (!alertFeeds.has(feed)) throw new Error(`Unsupported alert feed: ${feed}`);
}

function openAlerts(github, { owner, repo }, feed) {
  validateFeed(feed);
  const scanner = feed === "codeql" ? github.rest.codeScanning : github.rest.dependabot;
  return github.paginate(scanner.listAlertsForRepo, { owner, repo, state: "open", per_page: 100 });
}

const compactCodeqlAlert = (alert) => ({
  ref: `code-scanning:${alert.number}`,
  url: alert.html_url,
  trackingIssues: (alert.linked_issues ?? []).map(issue => issue.html_url),
  rule: alert.rule?.id ?? "unknown-rule",
  severity: alert.rule?.security_severity_level ?? alert.rule?.severity ?? "unknown",
  description: alert.rule?.description ?? alert.rule?.name ?? "No description supplied.",
  location: alert.most_recent_instance?.location?.path ?? "unknown location",
});

const compactDependabotAlert = (alert) => ({
  ref: `dependabot:${alert.number}`,
  url: alert.html_url,
  ghsa: alert.security_advisory?.ghsa_id ?? "unknown-advisory",
  severity: alert.security_advisory?.severity ?? "unknown",
  package: alert.dependency?.package?.name ?? "unknown-package",
  ecosystem: alert.dependency?.package?.ecosystem ?? "unknown-ecosystem",
  manifest: alert.dependency?.manifest_path ?? "unknown manifest",
  summary: alert.security_advisory?.summary ?? alert.security_advisory?.description ?? "No summary supplied.",
});

async function collectAlerts(github, repository, feed) {
  const results = await openAlerts(github, repository, feed);
  if (feed === "codeql") return { feed, alerts: results.map(compactCodeqlAlert) };

  const alerts = results.map(compactDependabotAlert);
  if (feed === "vulnerability") return { feed, alerts };
  const malwareGhsas = new Set();
  for (const ghsa of new Set(alerts.map(alert => alert.ghsa))) {
    const { data: advisory } = await github.request("GET /advisories/{ghsa_id}", {
      ghsa_id: ghsa, headers: { "X-GitHub-Api-Version": "2022-11-28" },
    });
    if (advisory.ghsa_id !== ghsa || !["reviewed", "unreviewed", "malware"].includes(advisory.type)) {
      throw new Error(`Cannot classify source advisory ${ghsa}; no issues were changed.`);
    }
    if (advisory.type === "malware") malwareGhsas.add(ghsa);
  }
  return { feed, alerts: alerts.filter(alert => malwareGhsas.has(alert.ghsa)) };
}

module.exports = { alertFeeds, collectAlerts, openAlerts, validateFeed };
