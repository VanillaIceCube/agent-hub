"use strict";

const assert = require("node:assert/strict");
const { evaluateCodeqlResults } = require("../../../shared/review/scripts/evaluate-codeql-results");
const test = require("node:test");
const { prepare } = require("../../review/scripts/reviewer");
const fs = require("node:fs");
const path = require("node:path");

test("RoboCop requires CodeQL coverage and successful applicable gates", () => {
  const gates = { dependency_vulnerability: "success", dependency_malware: "success", secret_scan: "success" };
  const result = (upstream_gates, approval_eligible, repo = "app") => prepare({
    client: { context: { repo: { repo } } },
    evidence: { security: { upstream_gates, codeql_interpretation: { approval_eligible } } },
  });
  assert.equal(result(gates, true), true);
  assert.equal(result(gates, false), false);
  for (const gate of Object.keys(gates)) assert.equal(result({ ...gates, [gate]: "failure" }, true), false);
  assert.equal(result({ ...gates, dependency_malware: undefined }, true, "infrastructure"), true);
});

test("RoboCop bounds CodeQL evidence and explains when it blocks approval", () => {
  const prompt = fs.readFileSync(path.join(__dirname, "../../review/prompts/prompt.md"), "utf8");
  assert.match(prompt, /approval_eligible is false/);
  assert.match(prompt, /informational_pr_caller/);
  const evidence = evaluateCodeqlResults({ checkRuns: Array.from({ length: 100 }, (_, id) => ({ id, name: 'CodeQL', conclusion: 'neutral', output: { summary: 'x'.repeat(100000) } })) });
  assert.ok(Buffer.byteLength(JSON.stringify(evidence)) < 16000);
});
