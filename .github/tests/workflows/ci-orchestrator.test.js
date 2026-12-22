"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const YAML = require("yaml");

const workflow = YAML.parse(fs.readFileSync(path.join(__dirname, "../../workflows/ci-orchestrator.yml"), "utf8"));

test("Required CI waits for all gates and restricts reviewer credentials to same-repo PRs", () => {
  assert.equal(workflow.name, "CI");
  const required = workflow.jobs["workflow-lint"];
  assert.equal(required.name, "Workflow lint");
  assert.deepEqual(required.needs, ["lints", "tests"]);
  assert.equal(required.if, "always()");
  const { jobs } = workflow;
  const gates = ["lints", "tests", "codeql", "secrets", "dependency-vulnerability", "dependency-malware"];
  for (const [id, file] of [["lints", "gate-lint"], ["tests", "gate-test"]]) {
    assert.equal(jobs[id].uses, "VanillaIceCube/infrastructure/.github/workflows/" + file + ".yml@main");
    assert.deepEqual(jobs[id].with, { application: false });
  }
  assert.equal(jobs.result.name, "Required CI");
  assert.equal(jobs.result.if, "always()");
  assert.deepEqual(jobs.result.permissions, {});
  const reviewers = ["code-review", "build-review", "security-review"];
  assert.deepEqual([...jobs.result.needs].sort(), [...gates, ...reviewers].sort());
  for (const id of reviewers) {
    const job = jobs[id];
    assert.deepEqual([...job.needs].sort(), [...gates].sort());
    assert.deepEqual(job.with, jobs["code-review"].with);
    assert.equal(job.with.lint_result, "${{ needs.lints.result }}");
    assert.equal(job.with.test_result, "${{ needs.tests.result }}");
    assert.equal(job.with.dependency_vulnerability_result, "${{ needs.dependency-vulnerability.result }}");
    assert.equal(job.with.dependency_vulnerability_report, "${{ needs.dependency-vulnerability.outputs.vulnerability_report }}");
    assert.deepEqual(job.permissions, jobs["code-review"].permissions);
    assert.equal(job.permissions.actions, "read");
    assert.equal(job.permissions["security-events"], "read");
    assert.equal(job.permissions["vulnerability-alerts"], "read");
    assert.ok(job.if.includes("github.event.pull_request.head.repo.full_name == github.repository"));
    assert.equal(job.with.publish, "${{ vars.AGENT_HUB_REVIEW_PUBLISHING_ENABLED == 'true' }}");
    assert.equal(Object.keys(job.secrets).filter(key => key.endsWith("_OPENAI_API_KEY")).length, 1);
  }
});

test("existing and incoming callers can pass their evidence during the reviewer rollout", () => {
  for (const kind of ["code", "build", "security"]) {
    const file = path.join(__dirname, "../../workflows/review-" + kind + ".yml");
    const inputs = YAML.parse(fs.readFileSync(file, "utf8")).on.workflow_call.inputs;
    for (const key of Object.keys(workflow.jobs[kind + "-review"].with)) assert.ok(inputs[key], key);
    for (const key of ["lint_result", "test_result", "secret_scan_report", "secret_scan_result",
      "codeql_result", "codeql_scope_status", "codeql_scope_python", "codeql_scope_javascript", "codeql_scope_actions",
      "dependency_vulnerability_result", "dependency_vulnerability_report", "dependency_malware_result", "dependency_malware_report"]) {
      assert.equal(inputs[key].type, "string", key);
      assert.ok(!inputs[key].required, key);
    }
  }
});
