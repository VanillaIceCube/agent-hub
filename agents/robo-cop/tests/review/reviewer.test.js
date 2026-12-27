"use strict";

const assert = require("node:assert/strict");
const { evaluateCodeqlResults } = require("../../../shared/review/scripts/evaluate-codeql-results");
const test = require("node:test");
const { gateChecks } = require("../../review/scripts/reviewer");
const fs = require("node:fs");
const path = require("node:path");

test("RoboCop requires CodeQL coverage and successful applicable gates", () => {
  const gates = { codeql: "success", dependency_vulnerability: "success", dependency_malware: "success", secret_scan: "success" };
  const statuses = (changes, eligible = true) => gateChecks({
    evidence: { security: { upstream_gates: { ...gates, ...changes }, codeql_interpretation: { approval_eligible: eligible } } },
  }).map(row => row.status);
  assert.deepEqual(statuses({}), ["passed", "passed", "passed", "passed"]);
  assert.equal(statuses({}, false)[0], "unavailable");
  assert.equal(statuses({ codeql: "failure" })[0], "failed");
  assert.equal(statuses({ secret_scan: "failure" })[1], "failed");
  assert.equal(statuses({ dependency_malware: undefined })[3], "unavailable");
  const noPackages = { dependency_malware_scope: "out_of_scope" };
  assert.deepEqual(statuses(noPackages), ["passed", "passed", "passed", "not_applicable"]);
  assert.equal(statuses({ ...noPackages, dependency_malware: "failure" })[3], "failed");
  assert.equal(statuses({ ...noPackages, dependency_vulnerability: undefined })[2], "unavailable");
});

test("RoboCop bounds CodeQL evidence and explains when it blocks approval", () => {
  const prompt = fs.readFileSync(path.join(__dirname, "../../review/prompts/prompt.md"), "utf8");
  assert.match(prompt, /approval_eligible is false/);
  assert.match(prompt, /informational_pr_caller/);
  const evidence = evaluateCodeqlResults({ checkRuns: Array.from({ length: 100 }, (_, id) => ({ id, name: 'CodeQL', conclusion: 'neutral', output: { summary: 'x'.repeat(100000) } })) });
  assert.ok(Buffer.byteLength(JSON.stringify(evidence)) < 16000);
});
