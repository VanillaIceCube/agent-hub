"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const YAML = require("yaml");
const { resolveReview } = require("../../actions/resolve-review/resolve-review");
const read = file => YAML.parse(fs.readFileSync(path.resolve(__dirname, "../..", file), "utf8"));

test("sandbox and evidence jobs fetch only verified PR objects after the trusted checkout", () => {
  const { steps } = read("actions/resolve-review/action.yml").runs;
  const diff = steps.find(step => step.uses === "./.github/actions/get-pr-diff");
  assert.equal(diff.with.base_sha, "${{ steps.target.outputs.base }}");
  assert.equal(diff.with.head_sha, "${{ steps.target.outputs.head }}");
  for (const role of ["build", "code", "security"]) {
    const { jobs } = read("workflows/review-" + role + ".yml");
    for (const job of [jobs.evidence, jobs.sandbox]) {
      const checkouts = job.steps.filter(step => step.uses?.startsWith("actions/checkout@"));
      assert.deepEqual(checkouts, [job.steps[0]]);
      assert.deepEqual(checkouts[0].with, {
        repository: "${{ job.workflow_repository }}", ref: "${{ job.workflow_sha }}", "persist-credentials": false,
      });
      const target = job.steps.find(step => step.id === "target");
      assert.equal(target.uses, "./.github/actions/resolve-review");
      assert.equal(target.with.role, role);
      assert.equal(target.with.enabled, "${{ vars.AGENT_HUB_REVIEW_PUBLISHING_ENABLED }}");
    }
  }
});

test("manual reviews require a default-branch dispatch and CI evidence for the exact PR", async () => {
  const context = { eventName: "workflow_dispatch", ref: "refs/heads/other", payload: {} };
  const github = { rest: {
    pulls: { get: async () => ({ data: { head: { sha: "current" } } }) },
    actions: { getWorkflowRun: async () => ({ data: { event: "pull_request", head_sha: "old" } }) },
  } };
  const env = { ENABLED: "true",
    REVIEW_INPUTS: JSON.stringify({ mode: "preview", pr: 1, run: 2 }) };
  await assert.rejects(resolveReview({ context, github }, env), /Invalid review mode/);
  context.ref = "refs/heads/main";
  await assert.rejects(resolveReview({ context, github }, env), /exact CI run/);
});

test("automatic reviews stop before reading PR data when the repository switch is off", async () => {
  await assert.rejects(resolveReview({ context: { eventName: "pull_request" } },
    { REVIEW_INPUTS: "{}", ENABLED: "false" }), /publication is disabled/);
});
