"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const YAML = require("yaml");

const workflow = YAML.parse(fs.readFileSync(path.join(__dirname, "../../workflows/ci-orchestrator.yml"), "utf8"));

test("Required CI waits for all gates and restricts reviewer credentials to same-repo PRs", () => {
  const { jobs } = workflow;
  const gates = ["lint", "codeql", "secrets", "dependencies", "dependency-malware"];
  assert.equal(jobs.result.name, "Required CI");
  assert.equal(jobs.result.if, "always()");
  assert.deepEqual(jobs.result.permissions, {});
  assert.equal(jobs.result.steps.at(-1).run, "node policy/.github/scripts/require-ci.js");
  assert.deepEqual(jobs.result.steps.at(-1).env, { RESULTS: "${{ toJSON(needs) }}" });
  assert.equal(jobs.result.steps[0].with.repository, "VanillaIceCube/infrastructure");
  for (const stage of ["lint", "test"]) {
    assert.ok(jobs.lint.steps.some(step => step.run?.includes("policy/.github/scripts/check-agent-hub.js " + stage)));
  }
  const reviewers = ["code-review", "build-review", "security-review"];
  assert.deepEqual([...jobs.result.needs].sort(), [...gates, ...reviewers].sort());
  for (const id of reviewers) {
    const job = jobs[id];
    assert.ok(job.if.includes("github.event.pull_request.head.repo.full_name == github.repository"));
    assert.equal(job.with.publish, "${{ vars.AGENT_HUB_REVIEW_PUBLISHING_ENABLED == 'true' }}");
    assert.equal(Object.keys(job.secrets).filter(key => key.endsWith("_OPENAI_API_KEY")).length, 1);
  }
});
