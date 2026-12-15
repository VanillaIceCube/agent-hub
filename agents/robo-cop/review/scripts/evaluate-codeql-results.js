"use strict";

const { codeqlAnalyzers } = require("../../../shared/review/scripts/checks");

const LANGUAGE_DEFINITIONS = {
  python: {
    analyzerName: codeqlAnalyzers.python,
    category: "/language:python",
    baselineLanguages: ["python"],
    sourcePattern: /\.py$/,
  },
  javascript: {
    analyzerName: codeqlAnalyzers.javascript,
    category: "/language:javascript-typescript",
    baselineLanguages: ["javascript", "javascript-typescript"],
    sourcePattern: /\.(?:[cm]?[jt]s|[jt]sx)$/,
  },
  actions: {
    analyzerName: codeqlAnalyzers.actions,
    category: "/language:actions",
    baselineLanguages: ["actions"],
  },
};

function isTrue(value) {
  return value === true || String(value).toLowerCase() === "true";
}

function findAnalyzerCheck(checkRuns, analyzerName) {
  return checkRuns.filter((check) =>
    String(check.name || "")
      .toLowerCase()
      .endsWith(analyzerName.toLowerCase()),
  ).sort((left, right) => Number(right.id) - Number(left.id))[0];
}

// The full scan runs daily. Allow one delayed cycle without requiring a push scan.
const MAX_BASELINE_AGE_MS = 48 * 60 * 60 * 1000;
const PUSH_HOOK_WARNING =
  "1 issue was detected with this workflow: Please specify an on.push hook to analyze and see code scanning alerts from the default branch on the Security tab.";

function languageBaseline(scan, branch, language, now) {
  if (!scan) return { status: "missing" };
  const { run, jobs, analyses } = scan;
  const definition = LANGUAGE_DEFINITIONS[language];
  const job = jobs.find(({ name }) => name === definition.analyzerName ||
    name === `Full CodeQL scan / ${definition.analyzerName}`);
  if (!job) return { status: "missing_analyzer" };
  if (job.status !== "completed" || job.conclusion !== "success") {
    return { status: "unsuccessful_analyzer", conclusion: job.conclusion || job.status };
  }

  // GitHub returns newest first. A broken upload must not fall back to an older success.
  const key = `.github/workflows/alert-codeql.yml:analyze-${language}`;
  const analysis = analyses.find(record =>
    record.category === definition.category || record.analysis_key === key);
  if (!analysis) return { status: "missing" };
  const created = Date.parse(analysis.created_at);
  if (!Number.isFinite(created) || created > now) return { status: "invalid_timestamp" };
  if (now - created > MAX_BASELINE_AGE_MS) return { status: "stale", created_at: analysis.created_at };

  const matchesConfiguration =
    analysis.tool?.name === "CodeQL" && analysis.ref === `refs/heads/${branch}` &&
    analysis.category === definition.category && analysis.analysis_key === key &&
    analysis.environment === "{}" &&
    (analysis.language === undefined || definition.baselineLanguages.includes(analysis.language));
  // SARIF records have no run ID. The job window distinguishes repeated scans of the same SHA.
  const matchesJob =
    /^[a-f0-9]{40}$/.test(run.head_sha) && analysis.commit_sha === run.head_sha &&
    job.head_sha === run.head_sha && job.run_id === run.id &&
    Date.parse(job.started_at) <= created && created <= Date.parse(job.completed_at);
  if (!matchesConfiguration || !matchesJob) return { status: "misassociated" };

  // The analyses API normally reports processing errors without lifecycle fields.
  const rulesRan = Number.isInteger(analysis.rules_count) && analysis.rules_count > 0;
  if (analysis.error !== "" || analysis.warning || !rulesRan ||
      (analysis.status !== undefined && analysis.status !== "completed") ||
      (analysis.conclusion !== undefined && analysis.conclusion !== "success")) {
    return { status: "unsuccessful_analysis" };
  }
  return {
    status: "verified", analysis_id: analysis.id, created_at: analysis.created_at,
    results_count: analysis.results_count,
  };
}

function isPushHookWarning(annotation) {
  return annotation.path === ".github" && annotation.annotation_level === "warning" &&
    !annotation.title && !annotation.raw_details && annotation.message === PUSH_HOOK_WARNING;
}

function isSyntheticCodeqlSummary(check) {
  const name = String(check.name || "");
  return (
    check.conclusion === "neutral" &&
    /codeql$/i.test(name) &&
    !/analyze|detect codeql scope/i.test(name)
  );
}

function evaluateCodeqlResults({
  upstreamResult,
  scopeStatus,
  scope = {},
  languagePresence = {},
  checkRuns = [],
  securityAnnotations = [],
  headSha,
  runId,
  defaultBranch,
  defaultBranchScan,
  baselineQueryError = "",
  now = Date.now(),
}) {
  const normalizedUpstreamResult = String(upstreamResult || "unknown");
  const normalizedScopeStatus = String(scopeStatus || "unknown");
  const blockingReasons = [];
  const languages = {};
  const callerWarnings = [];
  const analyzers = {};
  const codeqlAnnotations = securityAnnotations.filter(annotation => /^CodeQL(?: \/|$)/.test(annotation.check));
  if (codeqlAnnotations.some(annotation => annotation.collection_error)) {
    blockingReasons.push("Could not verify CodeQL annotations.");
  }
  const failedResults = checkRuns.some(check => check.name === "CodeQL" && check.conclusion === "failure");
  if (failedResults || codeqlAnnotations.some(annotation => annotation.annotation_level === "failure")) {
    blockingReasons.push("The PR CodeQL results report a failure. Review the findings before approval.");
  }
  const warningChecks = new Set(codeqlAnnotations.filter(isPushHookWarning).map(annotation => annotation.check_run_id));
  for (const [language, { analyzerName }] of Object.entries(LANGUAGE_DEFINITIONS)) {
    const check = findAnalyzerCheck(checkRuns, analyzerName);
    analyzers[language] = check;
    if (!check || !warningChecks.has(check.id)) continue;
    const currentAnalyzer =
      check.name === `CodeQL / ${analyzerName}` && check.app?.slug === "github-actions" &&
      check.head_sha === headSha && check.status === "completed" && check.conclusion === "success" &&
      check.details_url?.endsWith(`/actions/runs/${runId}/job/${check.id}`);
    if (currentAnalyzer) {
      callerWarnings.push({ language, check_run_id: check.id });
    } else {
      blockingReasons.push(`${analyzerName}: Could not associate the push-hook warning with this PR run.`);
    }
  }

  if (normalizedUpstreamResult !== "success") {
    blockingReasons.push(
      `The aggregate CodeQL gate concluded ${normalizedUpstreamResult}.`,
    );
  }
  if (normalizedScopeStatus !== "success") {
    blockingReasons.push(
      `The CodeQL scope detector concluded ${normalizedScopeStatus}.`,
    );
  }

  for (const [language, definition] of Object.entries(LANGUAGE_DEFINITIONS)) {
    const rawScopeValue = scope[language];
    const scopeValueKnown =
      rawScopeValue === true ||
      rawScopeValue === false ||
      ["true", "false"].includes(String(rawScopeValue).toLowerCase());
    const presence = languagePresence[language] || {};
    const introduced = presence.base === false && presence.head === true;
    const absent = presence.base === false && presence.head === false;
    const requiredForPullRequest = isTrue(rawScopeValue) || introduced;
    const analyzerCheck = analyzers[language];
    let status;
    let reason;

    if (normalizedScopeStatus !== "success") {
      status = "evidence_gap";
      reason = "Scope detection did not complete successfully.";
    } else if (!scopeValueKnown) {
      status = "evidence_gap";
      reason =
        "The scope detector did not report a true or false result for this analyzer.";
    } else if (requiredForPullRequest) {
      if (analyzerCheck?.status === "completed" && analyzerCheck.conclusion === "success") {
        status = "analyzed";
        reason = introduced
          ? "The pull request introduces this language and its analyzer succeeded."
          : "The scope detector required this analyzer and it succeeded.";
      } else {
        status = "evidence_gap";
        reason = analyzerCheck
          ? `The required analyzer concluded ${analyzerCheck.conclusion || analyzerCheck.status || "unknown"}.`
          : "The required analyzer check was not found.";
      }
    } else if (analyzerCheck && !["success", "skipped"].includes(analyzerCheck.conclusion)) {
      status = "evidence_gap";
      reason = "An out-of-scope analyzer ran but did not complete successfully.";
    } else if (absent && analyzerCheck?.conclusion !== "success") {
      status = "out_of_scope";
      reason = "Scope detection omitted this analyzer and Git confirms there are no matching source files at the pull request base or head.";
    } else {
      status = "expected_skip";
      reason =
        "The path-aware scope detector omitted this analyzer because no matching files changed, and its default-branch baseline exists.";
    }

    let baseline;
    if (status === "out_of_scope") baseline = { status: "not_required" };
    else if (baselineQueryError) baseline = { status: "unavailable" };
    else baseline = languageBaseline(defaultBranchScan, defaultBranch, language, now);

    const baselinePresent = baseline.status === "verified";
    const needsBaseline = status === "expected_skip" || (status === "analyzed" && callerWarnings.length > 0);
    if (needsBaseline && !baselinePresent) {
      status = "evidence_gap";
      reason = baselineQueryError
        ? `The default-branch baseline could not be verified: ${String(baselineQueryError).slice(0, 500)}`
        : `There is no matching default-branch baseline for this analyzer (${baseline.status}).`;
    }

    if (status === "evidence_gap") {
      blockingReasons.push(`${definition.analyzerName}: ${reason}`);
    }

    languages[language] = {
      category: definition.category,
      required_for_pull_request: requiredForPullRequest,
      scope_value_known: scopeValueKnown,
      analyzer_conclusion: analyzerCheck?.conclusion || null,
      default_branch_baseline_present: baselinePresent,
      baseline,
      base_has_source: presence.base ?? null,
      head_has_source: presence.head ?? null,
      status,
      reason,
    };
  }

  const syntheticCodeqlSummaries = checkRuns
    .filter(isSyntheticCodeqlSummary)
    .slice(0, 10)
    .map((check) => ({
      id: check.id,
      name: check.name,
      conclusion: check.conclusion,
      output: String(check.output?.summary || "").slice(0, 1000),
      interpretation:
        blockingReasons.length === 0
          ? "informational_expected_scope_omission"
          : "informational_but_not_authoritative_over_evidence_gaps",
    }));

  return {
    authoritative: true,
    aggregate_gate_result: normalizedUpstreamResult,
    scope_detector_result: normalizedScopeStatus,
    default_branch: defaultBranch || "unknown",
    baseline_query: baselineQueryError ? "failed" : "succeeded",
    baseline_run: defaultBranchScan && {
      id: defaultBranchScan.run.id,
      event: defaultBranchScan.run.event,
      commit_sha: defaultBranchScan.run.head_sha,
    },
    push_hook_warnings: callerWarnings.map(warning => ({
      ...warning,
      interpretation: blockingReasons.length ? "unverified" : "informational_pr_caller",
    })),
    approval_eligible: blockingReasons.length === 0,
    interpretation: blockingReasons.length === 0 ? "complete" : "evidence_gap",
    languages,
    blocking_reasons: blockingReasons,
    synthetic_codeql_summaries: syntheticCodeqlSummaries,
    policy:
      "A neutral synthetic summary is informational for languages classified as expected_skip or out_of_scope. The aggregate gate, scope result, and required analyzer checks remain authoritative.",
  };
}

module.exports = { LANGUAGE_DEFINITIONS, evaluateCodeqlResults };
