"use strict";

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { evaluateCodeqlResults } = require("../../scripts/evaluate-codeql-results");
const getSecurityEvidence = require("../../scripts/get-security-evidence");

test('scope workflow outputs are forwarded to RoboCop and evidence handling stays bounded', () => {
  const base = path.join(__dirname, '../../workflows');
  const review = fs.readFileSync(path.join(base, 'review-security.yml'), 'utf8');
  for (const language of ['status', 'python', 'javascript', 'actions']) {
    assert.equal(require('yaml').parse(review).on.workflow_call.inputs['codeql_scope_' + language].type, 'string');
    assert.ok(review.includes('inputs.codeql_scope_' + language));
  }
  assert.match(review, /get-security-evidence\.js/);
  const collector = fs.readFileSync(path.join(__dirname, '../../scripts/get-security-evidence.js'), 'utf8');
  assert.match(collector, /codeql_interpretation: codeqlInterpretation/);
  assert.match(review, /approval_eligible is false/);
  assert.match(review, /informational_pr_caller/);
  const evidence = evaluateCodeqlResults({ checkRuns: Array.from({ length: 100 }, (_, id) => ({ id, name: 'CodeQL', conclusion: 'neutral', output: { summary: 'x'.repeat(100000) } })) });
  assert.ok(Buffer.byteLength(JSON.stringify(evidence)) < 16000);
});

test("RoboCop marks malware out of scope only after a successful zero-package scan", async t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "malware-evidence-"));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  for (const key of ["RUNNER_TEMP", "DEPENDENCY_MALWARE_RESULT", "DEPENDENCY_MALWARE_REPORT"]) {
    const previous = process.env[key];
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  process.env.RUNNER_TEMP = temp;
  const github = {
    paginate: async () => [],
    rest: { checks: {}, pulls: {}, codeScanning: {} },
  };
  const context = {
    repo: { owner: "fixture", repo: "agent-hub" },
    payload: { repository: { default_branch: "main" }, pull_request: { number: 1, head: { sha: "fixture" } } },
  };
  const header = "# Malware Review\n\nAdded/changed public registry package versions reviewed: ";
  const zero = header + "0 npm, 0 PyPI.\n\n";
  for (const [result, report, scope] of [
    ["success", zero, "out_of_scope"],
    ["success", header + "2 npm, 0 PyPI.\n\n", undefined],
    ["failure", zero, undefined],
    ["success", "", undefined],
    ["unknown", "", undefined],
  ]) {
    process.env.DEPENDENCY_MALWARE_RESULT = result;
    process.env.DEPENDENCY_MALWARE_REPORT = report;
    await getSecurityEvidence({ github, context });
    const evidence = JSON.parse(fs.readFileSync(path.join(temp, "security-evidence.json"), "utf8"));
    assert.equal(evidence.upstream_gates.dependency_malware, result);
    assert.equal(evidence.upstream_gates.dependency_malware_scope, scope);
    assert.equal(evidence.gate_reports.dependency_malware, report);
  }
});

function frontendReview(t) {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "security-evidence-"));
  t.after(() => fs.rmSync(workspace, { recursive: true, force: true }));
  const environment = {
    GITHUB_WORKSPACE: workspace, RUNNER_TEMP: workspace, CODEQL_RESULT: "success",
    CODEQL_SCOPE_STATUS: "success", CODEQL_SCOPE_PYTHON: "false",
    CODEQL_SCOPE_JAVASCRIPT: "true", CODEQL_SCOPE_ACTIONS: "true",
  };
  for (const [key, value] of Object.entries(environment)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  return workspace;
}

test("RoboCop verifies language presence in the exact PR Git trees", async t => {
  const workspace = frontendReview(t);
  const subject = path.join(workspace, "subject");
  fs.mkdirSync(subject);
  const git = (...args) => execFileSync("git", args, { cwd: subject, encoding: "utf8" }).trim();
  git("init", "--bare", "--quiet");
  const blob = execFileSync("git", ["hash-object", "-w", "--stdin"], {
    cwd: subject, input: "fixture\n", encoding: "utf8",
  }).trim();
  const snapshot = () => git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.test",
    "-c", "commit.gpgsign=false", "commit-tree", git("write-tree"), "-m", "fixture");
  git("update-index", "--add", "--cacheinfo", `100644,${blob},src/example.mts`);
  const javascriptOnly = snapshot();
  git("update-index", "--add", "--cacheinfo", `100644,${blob},src/example.py`);
  const withPython = snapshot();

  const listForRef = Symbol("check runs");
  const checkRuns = ["Analyze JavaScript/TypeScript", "Analyze GitHub Actions"].map((name, id) =>
    ({ id, name: "CodeQL / " + name, status: "completed", conclusion: "success" }));
  const github = {
    paginate: async method => method === listForRef ? checkRuns : [],
    rest: {
      checks: { listForRef, listAnnotations: Symbol("annotations") },
      pulls: { listFiles: Symbol("changed files") },
      codeScanning: { listRecentAnalyses: Symbol("analyses") },
    },
  };
  async function collect(base, head, ref = "main") {
    await getSecurityEvidence({ github, context: {
      repo: { owner: "fixture", repo: "agent-hub" },
      payload: { repository: { default_branch: "main" },
        pull_request: { number: 1, base: { ref, sha: base }, head: { sha: head } } },
    } });
    return JSON.parse(fs.readFileSync(path.join(workspace, "security-evidence.json"), "utf8"))
      .codeql_interpretation;
  }

  const absent = await collect(javascriptOnly, javascriptOnly);
  assert.equal(absent.languages.python.status, "out_of_scope");
  assert.equal(absent.languages.python.baseline.status, "not_required");
  assert.equal(absent.languages.javascript.head_has_source, true);
  assert.equal(absent.approval_eligible, true);

  const introduced = await collect(javascriptOnly, withPython);
  assert.equal(introduced.languages.python.required_for_pull_request, true);
  assert.equal(introduced.approval_eligible, false);

  const removed = await collect(withPython, javascriptOnly);
  assert.equal(removed.languages.python.base_has_source, true);
  assert.equal(removed.approval_eligible, false);

  const nonDefault = await collect(javascriptOnly, javascriptOnly, "maintenance");
  assert.equal(nonDefault.languages.python.base_has_source, null);
  assert.equal(nonDefault.approval_eligible, false);
});

// Notoli #1220 had a neutral Python summary and two successful PR analyzers
// with identical warnings. The previous scheduled scan used a different SHA.
function codeqlReview(t) {
  const workspace = frontendReview(t);
  t.mock.method(Date, "now", () => Date.parse("2026-12-08T00:12:21Z"));
  const head = "b".repeat(40);
  const run = {
    id: 45, head_sha: "a".repeat(40), head_branch: "main", path: ".github/workflows/alert-codeql.yml",
    event: "schedule", status: "completed", conclusion: "success",
  };
  const runs = [run];
  const names = ["Analyze Python", "Analyze JavaScript/TypeScript", "Analyze GitHub Actions"];
  const jobs = names.map(name => ({
    name: "Full CodeQL scan / " + name, run_id: run.id, head_sha: run.head_sha,
    status: "completed", conclusion: "success",
    started_at: "2026-12-07T21:25:02Z", completed_at: "2026-12-07T21:26:18Z",
  }));
  const analyses = ["python", "javascript", "actions"].map((language, i) => ({
    id: 100 + i, tool: { name: "CodeQL" }, ref: "refs/heads/main", commit_sha: run.head_sha,
    analysis_key: `${run.path}:analyze-${language}`, environment: "{}",
    category: language === "javascript" ? "/language:javascript-typescript" : "/language:" + language,
    created_at: "2026-12-07T21:25:46Z", error: "", warning: "", rules_count: 27, results_count: i ? 0 : 2,
  }));
  const checks = names.map((name, id) => ({
    id, name: "CodeQL / " + name, app: { slug: "github-actions" }, head_sha: head, status: "completed",
    details_url: `https://github.com/fixture/app/actions/runs/78/job/${id}`,
    conclusion: id ? "success" : "skipped",
  }));
  checks.push({ id: 3, name: "CodeQL", conclusion: "neutral", output: { summary: "Missing /language:python" } });
  const warning = {
    annotation_level: "warning", path: ".github", start_line: 71, title: "", raw_details: "",
    message: "1 issue was detected with this workflow: Please specify an on.push hook to analyze and see code scanning alerts from the default branch on the Security tab.",
  };
  const annotations = [[], [{ ...warning }], [{ ...warning }], []];
  const actions = {
    getWorkflow: async () => ({ data: { state: "active" } }),
    listWorkflowRuns: async ({ workflow_id, branch }) => {
      assert.equal(workflow_id, "alert-codeql.yml");
      assert.equal(branch, "main");
      return { data: { workflow_runs: runs } };
    },
    listJobsForWorkflowRun: async ({ run_id }) => ({
      data: { jobs: run_id === run.id ? jobs : [{ name: "aggregate / aggregate", conclusion: "success" }] },
    }),
  };
  const github = {
    rest: {
      actions, checks: { listForRef() {}, listAnnotations() {} }, pulls: { listFiles() {} },
      codeScanning: { listRecentAnalyses: async ({ ref, tool_name }) => {
        assert.equal(ref, "refs/heads/main");
        assert.equal(tool_name, "CodeQL");
        return { data: analyses };
      } },
    },
    async paginate(method, params) {
      if (method === this.rest.checks.listForRef) {
        assert.equal(params.ref, head);
        return checks;
      }
      if (method === this.rest.checks.listAnnotations) {
        const result = annotations[params.check_run_id];
        if (result instanceof Error) throw result;
        return result;
      }
      return [];
    },
  };
  async function collect() {
    const passed = await getSecurityEvidence({ github, context: {
      repo: { owner: "fixture", repo: "app" }, runId: 78,
      payload: { repository: { default_branch: "main" }, pull_request: { number: 1220, head: { sha: head } } },
    } });
    const evidence = JSON.parse(fs.readFileSync(path.join(workspace, "security-evidence.json"), "utf8"));
    assert.equal(passed, evidence.codeql_interpretation.approval_eligible);
    return evidence;
  }
  return { collect, runs, jobs, analyses, checks, annotations, actions, github };
}

test("a verified full scan explains only the PR caller warnings, even with existing baseline alerts", async t => {
  const { collect, runs } = codeqlReview(t);
  runs.unshift({ ...runs[0], id: 46, event: "workflow_dispatch" }); // Reconciliation only.
  const { codeql_interpretation: result, security_annotations } = await collect();
  assert.equal(result.approval_eligible, true);
  assert.equal(result.baseline_run.event, "schedule");
  assert.equal(result.languages.python.status, "expected_skip");
  assert.equal(result.languages.python.baseline.results_count, 2);
  assert.deepEqual(result.push_hook_warnings, [
    { language: "javascript", check_run_id: 1, interpretation: "informational_pr_caller" },
    { language: "actions", check_run_id: 2, interpretation: "informational_pr_caller" },
  ]);
  assert.equal(security_annotations.length, 2);
  assert.match(security_annotations[0].message, /on\.push/);
});

test("a visibility warning requires the latest scan and matching SARIF for every applicable language", async t => {
  for (const [scenario, change] of Object.entries({
    missing: f => f.analyses.pop(),
    failed: f => f.runs.unshift({ ...f.runs[0], id: 46, conclusion: "failure" }),
    pending: f => f.runs.unshift({ ...f.runs[0], id: 46, status: "in_progress", conclusion: null }),
    stale: f => { f.analyses[1].created_at = "2026-12-05T21:25:46Z"; },
    wrongCommit: f => { f.analyses[1].commit_sha = "c".repeat(40); },
    failedJob: f => { f.jobs[2].conclusion = "failure"; },
    wrongLanguage: f => { f.analyses[1].analysis_key = f.analyses[2].analysis_key; },
    disabled: f => { f.actions.getWorkflow = async () => ({ data: { state: "disabled_manually" } }); },
    unavailable: f => { f.actions.listWorkflowRuns = async () => { throw new Error("403"); }; },
    noSarifAccess: f => { f.github.rest.codeScanning.listRecentAnalyses = async () => { throw new Error("403"); }; },
    missingAnnotations: f => { f.annotations[3] = new Error("403"); },
  })) {
    await t.test(scenario, async t => {
      const fixture = codeqlReview(t);
      change(fixture);
      const { codeql_interpretation: result } = await fixture.collect();
      assert.equal(result.approval_eligible, false);
      assert.ok(result.blocking_reasons.length > 0);
      assert.equal(result.push_hook_warnings[0].interpretation, "unverified");
    });
  }
});

test("unrelated warnings, another run and real findings never acquire the caller exemption", async t => {
  const { collect, annotations, checks } = codeqlReview(t);
  annotations[1][0].message += " Additional security finding.";
  checks[2].details_url = "https://github.com/fixture/app/actions/runs/77/job/2";
  const other = await collect();
  assert.deepEqual(other.codeql_interpretation.push_hook_warnings, []);
  assert.equal(other.codeql_interpretation.approval_eligible, false);
  assert.match(other.security_annotations[0].message, /Additional security finding/);
  checks[2].details_url = "https://github.com/fixture/app/actions/runs/78/job/2";
  annotations[3].push({ annotation_level: "failure", path: "src/redirect.js", message: "Unvalidated redirect" });
  const finding = await collect();
  assert.equal(finding.codeql_interpretation.approval_eligible, false);
  assert.equal(finding.security_annotations.at(-1).message, "Unvalidated redirect");
  assert.match(finding.codeql_interpretation.blocking_reasons[0], /report a failure/);
  annotations[3] = [];
  checks[3].conclusion = "failure";
  assert.equal((await collect()).codeql_interpretation.approval_eligible, false);
});
