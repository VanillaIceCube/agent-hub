"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { evaluateCodeqlResults } = require("../../scripts/evaluate-codeql-results");

test('docs-only PRs require all three completed default-branch baselines', () => {
  const input = {
    upstreamResult: 'success', scopeStatus: 'success',
    scope: { python: false, javascript: false, actions: false },
    defaultBranchAnalyses: [baseline('/language:python', 'python'), baseline('/language:javascript-typescript', 'javascript'), baseline('/language:actions', 'actions')],
  };
  assert.equal(evaluateCodeqlResults(input).approval_eligible, true);
  for (let index = 0; index < 3; index++) {
    const partial = input.defaultBranchAnalyses.filter((_, candidate) => candidate !== index);
    assert.equal(evaluateCodeqlResults({ ...input, defaultBranchAnalyses: partial }).approval_eligible, false);
  }
});

test("only a verified absence and an omitted analyzer waive a baseline", () => {
  const input = {
    upstreamResult: "success",
    scopeStatus: "success",
    scope: { python: false, javascript: true, actions: true },
    languagePresence: { python: { base: false, head: false } },
    checkRuns: [successfulCheck("Analyze JavaScript/TypeScript"), successfulCheck("Analyze GitHub Actions")],
  };
  const evidence = evaluateCodeqlResults({ ...input, baselineQueryError: "API unavailable" });
  assert.equal(evidence.approval_eligible, true);
  assert.equal(evidence.languages.python.status, "out_of_scope");

  const analyzer = successfulCheck("Analyze Python");
  const skipped = evaluateCodeqlResults({
    ...input, checkRuns: [...input.checkRuns, { ...analyzer, conclusion: "skipped" }],
  });
  assert.equal(skipped.languages.python.status, "out_of_scope");

  for (const overrides of [
    { languagePresence: { python: { base: true, head: false } } },
    { languagePresence: { python: { head: false } } },
    { scope: { ...input.scope, python: "unknown" } },
    { scope: { ...input.scope, python: true } },
    { checkRuns: [...input.checkRuns, { ...analyzer, conclusion: "failure" }] },
  ]) {
    const gap = evaluateCodeqlResults({ ...input, ...overrides });
    assert.equal(gap.approval_eligible, false);
    assert.equal(gap.languages.python.status, "evidence_gap");
  }
});

test("language introduction requires a successful PR analyzer even with a baseline and scope false", () => {
  const input = {
    upstreamResult: "success",
    scopeStatus: "success",
    scope: { python: false, javascript: true, actions: true },
    languagePresence: { python: { base: false, head: true } },
    defaultBranchAnalyses: [baseline("/language:python", "python")],
    checkRuns: [successfulCheck("Analyze JavaScript/TypeScript"), successfulCheck("Analyze GitHub Actions")],
  };
  const analyzer = successfulCheck("Analyze Python");
  for (const checkRuns of [
    input.checkRuns,
    [...input.checkRuns, { ...analyzer, conclusion: "skipped" }],
    [...input.checkRuns, { ...analyzer, conclusion: "failure" }],
  ]) {
    const gap = evaluateCodeqlResults({ ...input, checkRuns });
    assert.equal(gap.approval_eligible, false);
    assert.equal(gap.languages.python.required_for_pull_request, true);
  }
  const verified = evaluateCodeqlResults({ ...input, checkRuns: [...input.checkRuns, analyzer] });
  assert.equal(verified.approval_eligible, true);
  assert.equal(verified.languages.python.status, "analyzed");
});

test('failed out-of-scope analyses stay gaps and successful reruns use the newest check', () => {
  const input = { upstreamResult: 'success', scopeStatus: 'success', scope: { python: false, javascript: true, actions: true },
    defaultBranchAnalyses: [baseline('/language:python', 'python')],
    checkRuns: [successfulCheck('Analyze JavaScript/TypeScript'), successfulCheck('Analyze GitHub Actions'), { ...successfulCheck('Analyze Python'), id: 10, conclusion: 'cancelled' }],
  };
  assert.equal(evaluateCodeqlResults(input).approval_eligible, false);
  input.checkRuns.push({ ...successfulCheck('Analyze Python'), id: 11 });
  assert.equal(evaluateCodeqlResults(input).approval_eligible, true);
});

const successfulCheck = (name) => ({
  id: name,
  name: `CodeQL / ${name}`,
  status: "completed",
  conclusion: "success",
  output: { summary: "" },
});

const baseline = (category, language, overrides = {}) => ({
  category,
  language,
  commit_sha: "abc123",
  created_at: "2026-08-14T00:00:00Z",
  error: "",
  ...overrides,
});

test("accepts a frontend-only pull request with an expected Python skip", () => {
  const evidence = evaluateCodeqlResults({
    upstreamResult: "success",
    scopeStatus: "success",
    scope: { python: "false", javascript: "true", actions: "true" },
    checkRuns: [
      successfulCheck("Analyze JavaScript/TypeScript"),
      successfulCheck("Analyze GitHub Actions"),
      {
        id: 99,
        name: "CodeQL",
        status: "completed",
        conclusion: "neutral",
        output: {
          summary:
            "The /language:python configuration present on refs/heads/main was not present in this analysis.",
        },
      },
    ],
    defaultBranch: "main",
    defaultBranchAnalyses: [baseline("/language:python", "python")],
  });

  assert.equal(evidence.approval_eligible, true);
  assert.equal(evidence.languages.python.status, "expected_skip");
  assert.equal(evidence.languages.javascript.status, "analyzed");
  assert.equal(evidence.languages.actions.status, "analyzed");
  assert.equal(
    evidence.synthetic_codeql_summaries[0].interpretation,
    "informational_expected_scope_omission",
  );
});

test("accepts a backend-only pull request with an expected JavaScript skip", () => {
  const evidence = evaluateCodeqlResults({
    upstreamResult: "success",
    scopeStatus: "success",
    scope: { python: true, javascript: false, actions: true },
    checkRuns: [
      successfulCheck("Analyze Python"),
      successfulCheck("Analyze GitHub Actions"),
    ],
    defaultBranch: "main",
    defaultBranchAnalyses: [
      baseline("/language:javascript-typescript", "javascript-typescript"),
    ],
  });

  assert.equal(evidence.approval_eligible, true);
  assert.equal(evidence.languages.python.status, "analyzed");
  assert.equal(evidence.languages.javascript.status, "expected_skip");
  assert.equal(evidence.languages.actions.status, "analyzed");
});

test("requires all analyzers for workflow or shared-automation changes", () => {
  const evidence = evaluateCodeqlResults({
    upstreamResult: "success",
    scopeStatus: "success",
    scope: { python: true, javascript: true, actions: true },
    checkRuns: [
      successfulCheck("Analyze Python"),
      successfulCheck("Analyze JavaScript/TypeScript"),
      successfulCheck("Analyze GitHub Actions"),
    ],
    defaultBranch: "main",
  });

  assert.equal(evidence.approval_eligible, true);
  assert.deepEqual(
    Object.values(evidence.languages).map((language) => language.status),
    ["analyzed", "analyzed", "analyzed"],
  );
});

test("preserves an evidence gap when scope detection fails", () => {
  const evidence = evaluateCodeqlResults({
    upstreamResult: "failure",
    scopeStatus: "failure",
    scope: {},
    checkRuns: [],
    defaultBranch: "main",
  });

  assert.equal(evidence.approval_eligible, false);
  assert.equal(evidence.interpretation, "evidence_gap");
  assert.match(evidence.blocking_reasons[0], /aggregate CodeQL gate/);
  assert.match(evidence.blocking_reasons[1], /scope detector/);
});

test("preserves an evidence gap when the aggregate gate fails", () => {
  const evidence = evaluateCodeqlResults({
    upstreamResult: "failure",
    scopeStatus: "success",
    scope: { python: true, javascript: true, actions: true },
    checkRuns: [
      successfulCheck("Analyze Python"),
      successfulCheck("Analyze JavaScript/TypeScript"),
      successfulCheck("Analyze GitHub Actions"),
    ],
    defaultBranch: "main",
  });

  assert.equal(evidence.approval_eligible, false);
  assert.match(evidence.blocking_reasons[0], /concluded failure/);
});

test("preserves an evidence gap for a genuinely missing default-branch baseline", () => {
  const evidence = evaluateCodeqlResults({
    upstreamResult: "success",
    scopeStatus: "success",
    scope: { python: false, javascript: true, actions: true },
    checkRuns: [
      successfulCheck("Analyze JavaScript/TypeScript"),
      successfulCheck("Analyze GitHub Actions"),
    ],
    defaultBranch: "main",
    defaultBranchAnalyses: [],
  });

  assert.equal(evidence.approval_eligible, false);
  assert.equal(evidence.languages.python.status, "evidence_gap");
  assert.match(
    evidence.languages.python.reason,
    /no matching default-branch baseline/,
  );
});

test("rejects failed or incomplete default-branch analyses as baselines", () => {
  for (const invalidBaseline of [
    baseline("/language:python", "python", { error: "analysis failed" }),
    baseline("/language:python", "python", { commit_sha: "" }),
    baseline("/language:python", "python", { created_at: "" }),
    baseline("/language:python", "python", { status: "in_progress" }),
    baseline("/language:python", "python", { conclusion: "failure" }),
  ]) {
    const evidence = evaluateCodeqlResults({
      upstreamResult: "success",
      scopeStatus: "success",
      scope: { python: false, javascript: true, actions: true },
      checkRuns: [
        successfulCheck("Analyze JavaScript/TypeScript"),
        successfulCheck("Analyze GitHub Actions"),
      ],
      defaultBranch: "main",
      defaultBranchAnalyses: [invalidBaseline],
    });

    assert.equal(evidence.approval_eligible, false);
    assert.equal(
      evidence.languages.python.default_branch_baseline_present,
      false,
    );
    assert.equal(evidence.languages.python.status, "evidence_gap");
  }
});

test("preserves an evidence gap when an omitted baseline cannot be queried", () => {
  const evidence = evaluateCodeqlResults({
    upstreamResult: "success",
    scopeStatus: "success",
    scope: { python: false, javascript: true, actions: true },
    checkRuns: [
      successfulCheck("Analyze JavaScript/TypeScript"),
      successfulCheck("Analyze GitHub Actions"),
    ],
    defaultBranch: "main",
    baselineQueryError: "API rate limit exceeded",
  });

  assert.equal(evidence.approval_eligible, false);
  assert.match(evidence.languages.python.reason, /could not be verified/);
});

test("does not reinterpret an unknown scope output as an intentional skip", () => {
  const evidence = evaluateCodeqlResults({
    upstreamResult: "success",
    scopeStatus: "success",
    scope: { python: "unknown", javascript: true, actions: true },
    checkRuns: [
      successfulCheck("Analyze JavaScript/TypeScript"),
      successfulCheck("Analyze GitHub Actions"),
    ],
    defaultBranch: "main",
    defaultBranchAnalyses: [baseline("/language:python", "python")],
  });

  assert.equal(evidence.approval_eligible, false);
  assert.equal(evidence.languages.python.scope_value_known, false);
  assert.match(
    evidence.languages.python.reason,
    /did not report a true or false/,
  );
});
