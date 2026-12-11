"use strict";

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { evaluateCodeqlResults, LANGUAGE_DEFINITIONS } = require('./evaluate-codeql-results');

async function readDefaultBranchScan(github, repository, branch) {
  if (!branch) throw new Error('Missing default branch.');
  const workflow = { ...repository, workflow_id: 'alert-codeql.yml' };
  const { actions, codeScanning } = github.rest;
  const { data: caller } = await actions.getWorkflow(workflow);
  if (caller.state !== 'active') throw new Error('The CodeQL baseline workflow is inactive.');

  // Look past verified reconciliation-only dispatches, never past a failed or pending scan.
  const { data: { workflow_runs: runs } } = await actions.listWorkflowRuns({
    ...workflow, branch, per_page: 5,
  });
  for (const run of runs) {
    if (run.head_branch !== branch || run.path !== '.github/workflows/alert-codeql.yml' ||
        !['schedule', 'workflow_dispatch', 'push'].includes(run.event)) {
      throw new Error('Unexpected default-branch CodeQL workflow run.');
    }
    if (run.status !== 'completed' || run.conclusion !== 'success') {
      throw new Error(`CodeQL baseline run ${run.id} is ${run.conclusion || run.status}.`);
    }
    const { data: { jobs } } = await actions.listJobsForWorkflowRun({
      ...repository, run_id: run.id, per_page: 100,
    });
    if (run.event === 'workflow_dispatch' &&
        jobs.some(job => /^aggregate( \/ aggregate)?$/.test(job.name) && job.conclusion === 'success') &&
        jobs.every(job => job.name.startsWith('aggregate') || job.conclusion === 'skipped')) continue;

    const { data: analyses } = await codeScanning.listRecentAnalyses({
      ...repository, ref: `refs/heads/${branch}`, tool_name: 'CodeQL', per_page: 100,
    });
    return { run, jobs, analyses };
  }
  throw new Error('No recent default-branch CodeQL scan found.');
}

function readLanguagePresence(workspace, pull, defaultBranch) {
  const base = pull.base?.sha;
  const head = pull.head?.sha;
  if (!workspace || !defaultBranch || pull.base?.ref !== defaultBranch ||
      ![base, head].every(sha => /^[a-f0-9]{40}$/.test(sha))) return {};

  const gitDir = path.join(workspace, 'subject');
  const readFiles = sha => execFileSync('git', [
    '--git-dir', gitDir, 'ls-tree', '-rz', '--full-tree', '--name-only', sha,
  ], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }).split('\0');

  try {
    const baseFiles = readFiles(base);
    const headFiles = readFiles(head);
    // Match Infrastructure's tree scope. It always includes the Actions analyzer in tree mode.
    return Object.fromEntries(Object.entries(LANGUAGE_DEFINITIONS)
      .filter(([, definition]) => definition.sourcePattern)
      .map(([language, { sourcePattern }]) => [language, {
        base: baseFiles.some(file => sourcePattern.test(file)),
        head: headFiles.some(file => sourcePattern.test(file)),
      }]));
  } catch (error) {
    console.warn('Could not verify CodeQL language presence in the PR commits:', error.message);
    return {};
  }
}

module.exports = async function getSecurityEvidence({ github, context }) {
  const { owner, repo } = context.repo;
  const infrastructure = repo === 'infrastructure';
  const pull = context.payload.pull_request;

  const checkRuns = await github.paginate(github.rest.checks.listForRef, {
    owner,
    repo,
    ref: pull.head.sha,
    per_page: 100,
  });
  const files = await github.paginate(github.rest.pulls.listFiles, {
    owner,
    repo,
    pull_number: pull.number,
    per_page: 100,
  });
  const sensitivePaths = infrastructure
    ? /(^deploy\/|^scripts\/|^gateway\/|compose\.ya?ml$|^\.github\/|pyproject\.toml|uv\.lock|requirements|package|Dockerfile|auth|token|secret|password)/i
    : /(^backend\/authentication\/|\/permissions?\.py$|\/settings\.py$|\/urls\.py$|(?:requirements\.txt|pyproject\.toml|uv\.lock)$|package-lock\.json$|package\.json$|^\.github\/(?:workflows|actions|scripts|tests)\/|^deploy\/|Dockerfile|nginx|auth|csrf|cors|token|secret|password)/i;
  const securitySensitiveFiles = files
    .map((file) => file.filename)
    .filter((filename) => sensitivePaths.test(filename));

  const securityChecks = checkRuns
    .filter((check) => /gitleaks|secret scan|malware|vulnerab|dependency|codeql|security/i.test(check.name || ''))
    .map((check) => ({
      id: check.id,
      name: check.name,
      status: check.status,
      conclusion: check.conclusion,
      output: check.output?.summary || '',
    }));

  const defaultBranch = context.payload.repository.default_branch;
  let defaultBranchScan;
  let baselineQueryError = '';
  try {
    defaultBranchScan = await readDefaultBranchScan(github, { owner, repo }, defaultBranch);
  } catch (error) {
    baselineQueryError = error.message;
  }

  const securityAnnotations = [];
  for (const check of securityChecks) {
    try {
      const annotations = await github.paginate(github.rest.checks.listAnnotations, {
        owner,
        repo,
        check_run_id: check.id,
        per_page: 100,
      });
      securityAnnotations.push(...annotations.map((annotation) => ({
        check: check.name,
        check_run_id: check.id,
        path: annotation.path,
        start_line: annotation.start_line,
        end_line: annotation.end_line,
        annotation_level: annotation.annotation_level,
        title: annotation.title,
        message: annotation.message,
        raw_details: annotation.raw_details,
      })));
    } catch (error) {
      securityAnnotations.push({
        check: check.name,
        check_run_id: check.id,
        collection_error: error.message,
      });
    }
  }

  const codeqlInterpretation = evaluateCodeqlResults({
    upstreamResult: process.env.CODEQL_RESULT,
    scopeStatus: process.env.CODEQL_SCOPE_STATUS,
    scope: {
      python: process.env.CODEQL_SCOPE_PYTHON,
      javascript: process.env.CODEQL_SCOPE_JAVASCRIPT,
      actions: process.env.CODEQL_SCOPE_ACTIONS,
    },
    languagePresence: readLanguagePresence(process.env.GITHUB_WORKSPACE, pull, defaultBranch),
    checkRuns,
    securityAnnotations,
    headSha: pull.head.sha,
    runId: context.runId,
    defaultBranch,
    defaultBranchScan,
    baselineQueryError,
  });

  const malwareResult = process.env.DEPENDENCY_MALWARE_RESULT;
  const malwareReport = process.env.DEPENDENCY_MALWARE_REPORT || '';
  const includeMalware = !infrastructure && malwareResult !== undefined;
  // Only the shared scanner's successful zero-package report proves the scan was out of scope.
  const malwareOutOfScope = malwareResult === 'success' &&
    /^# Malware Review\r?\n\r?\nAdded\/changed public registry package versions reviewed: 0 npm, 0 PyPI\.\r?\n/.test(malwareReport);

  const evidence = {
    pull_request: {
      number: pull.number,
      title: pull.title,
      author: pull.user?.login,
      head_sha: pull.head.sha,
    },
    upstream_gates: {
      codeql: process.env.CODEQL_RESULT,
      dependency_vulnerability: process.env.DEPENDENCY_VULNERABILITY_RESULT,
      ...(includeMalware && { dependency_malware: malwareResult }),
      ...(includeMalware && malwareOutOfScope && { dependency_malware_scope: 'out_of_scope' }),
      secret_scan: process.env.SECRET_SCAN_RESULT,
    },
    codeql_interpretation: codeqlInterpretation,
    gate_reports: {
      dependency_vulnerability: process.env.DEPENDENCY_VULNERABILITY_REPORT || '',
      ...(includeMalware && { dependency_malware: malwareReport }),
    },
    security_sensitive_files: securitySensitiveFiles,
    security_checks: securityChecks,
    security_annotations: securityAnnotations,
  };

  fs.writeFileSync(`${process.env.RUNNER_TEMP}/security-evidence.json`, JSON.stringify(evidence, null, 2));
  return codeqlInterpretation.approval_eligible;
};
