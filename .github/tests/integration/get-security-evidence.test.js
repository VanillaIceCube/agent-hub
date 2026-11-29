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

test("RoboCop verifies language presence in the exact PR Git trees", async t => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), "security-evidence-"));
  t.after(() => fs.rmSync(workspace, { recursive: true, force: true }));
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
