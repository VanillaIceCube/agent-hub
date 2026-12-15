"use strict";

const codeqlAnalyzers = {
  python: "Analyze Python",
  javascript: "Analyze JavaScript/TypeScript",
  actions: "Analyze GitHub Actions",
};
const sharedChecks = [
  "CodeQL / Detect CodeQL Scope",
  "Vulnerability / Vulnerability",
  ...Object.values(codeqlAnalyzers).map(name => `CodeQL / ${name}`),
];
const APP_CHECKS = ["Lints / Lint Results", "Tests / Test Results", "Malware / Malware", ...sharedChecks];
const INFRA_CHECKS = ["Lints / Infrastructure lint", "Tests / validate", "Secret scan / Gitleaks", ...sharedChecks];

async function probeReadEvidence({ readGithub, context, core }) {
  const report = { checks: "unknown", statuses: "unknown", branch_rules: "unknown" };
  if (!readGithub) return report;
  const pull = context.payload.pull_request;
  for (const [key, request] of [
    ["checks", () => readGithub.rest.checks.listForRef({ ...context.repo, ref: pull.head.sha, per_page: 1 })],
    [
      "statuses",
      () => readGithub.rest.repos.getCombinedStatusForRef({ ...context.repo, ref: pull.head.sha, per_page: 1 }),
    ],
    [
      "branch_rules",
      () => readGithub.rest.repos.getBranchRules({ ...context.repo, branch: pull.base.ref, per_page: 1 }),
    ],
  ]) {
    try {
      await request();
      report[key] = "readable";
    } catch (error) {
      report[key] = Number.isInteger(error.status) ? `unavailable_http_${error.status}` : "unavailable";
    }
  }
  core.info(`Reviewer read-only evidence access: ${JSON.stringify(report)}`);
  if (Object.values(report).some(value => value !== "readable"))
    core.warning(
      "Reviewer reconciliation evidence access is incomplete; no permission expansion or completion claim is implied.",
    );
  return report;
}

async function independentChecksPassed({ readGithub, github, repo, pull, head, personaName, reviewChecks }) {
  // These aggregate jobs depend on this review. They remain mandatory for merging.
  const dependent = new Set(["Required CI", "Auto Merge", ...reviewChecks[personaName]]);
  const params = { ...repo, ref: head, per_page: 100 };
  const { data: checks } = await readGithub.rest.checks.listForRef(params);
  if (checks.total_count > 100) return false;
  const independent = checks.check_runs.filter(check => !dependent.has(check.name));
  if (
    !independent.length ||
    independent.some(
      check => check.status !== "completed" || !["success", "neutral", "skipped"].includes(check.conclusion),
    )
  )
    return false;

  const passed = checks.check_runs.filter(check => check.status === "completed" && check.conclusion === "success");
  const expected = repo.repo === "infrastructure" ? INFRA_CHECKS : APP_CHECKS;
  for (const name of expected) {
    if (!passed.some(check => check.name === name && check.app?.slug === "github-actions")) return false;
  }
  for (const [persona, names] of Object.entries(reviewChecks)) {
    if (persona !== personaName && !passed.some(check => names.includes(check.name))) return false;
  }

  const { data: legacy } = await readGithub.rest.repos.getCombinedStatusForRef(params);
  if (!Array.isArray(legacy.statuses) || legacy.total_count !== legacy.statuses.length) return false;
  if (legacy.total_count && (legacy.state !== "success" || legacy.statuses.some(s => s.state !== "success")))
    return false;

  const { data: current } = await github.rest.pulls.get(pull);
  const { data: rules } = await readGithub.rest.repos.getBranchRules({
    ...repo,
    branch: current.base.ref,
    per_page: 100,
  });
  if (!Array.isArray(rules) || rules.length >= 100) return false;
  const required = rules
    .filter(rule => rule.type === "required_status_checks")
    .flatMap(rule => rule.parameters?.required_status_checks ?? []);
  return required.every(
    rule =>
      dependent.has(rule.context) ||
      passed.some(
        check => check.name === rule.context && (!rule.integration_id || check.app?.id === rule.integration_id),
      ) ||
      (!rule.integration_id && legacy.statuses.some(status => status.context === rule.context)),
  );
}

module.exports = { codeqlAnalyzers, independentChecksPassed, probeReadEvidence };
