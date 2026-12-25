"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const YAML = require("yaml");

const workflow = YAML.parse(fs.readFileSync(path.join(__dirname, "../../workflows/alert-codeql.yml"), "utf8"));

test("the daily codeql run sends only its own feed and RoboCop credentials to triage", () => {
  const job = workflow.jobs.aggregate;
  assert.ok(Object.hasOwn(workflow.on, "workflow_dispatch"));
  assert.equal(job.needs, undefined);
  assert.deepEqual(workflow.on.schedule, [{ cron: "0 0 * * *", timezone: "America/Los_Angeles" }]);
  assert.deepEqual(workflow.permissions, {});
  assert.equal(job.concurrency ?? workflow.concurrency, "security-alerts-codeql");
  assert.equal(job.uses, "./.github/workflows/triage-security.yml");
  assert.deepEqual(job.permissions, YAML.parse(fs.readFileSync(path.join(__dirname, "../../workflows/ci-orchestrator.yml"), "utf8")).jobs["code-review"].permissions);
  assert.deepEqual(job.with, { feed: "codeql", publish: true });
  assert.deepEqual(job.secrets, {
    ROBOCOP_PRIVATE_KEY: "${{ secrets.ROBOCOP_PRIVATE_KEY }}",
    ROBOCOP_OPENAI_API_KEY: "${{ secrets.ROBOCOP_TRIAGE_OPENAI_API_KEY }}",
  });
  assert.equal(workflow.on.workflow_dispatch.inputs.scan_only.default, false);
  assert.equal(job.if, "(github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') && !inputs.scan_only");
});

test("the baseline scan uses Infrastructure and runs independently of issue publication", () => {
  const { scan, aggregate } = workflow.jobs;
  assert.equal(aggregate.needs, undefined);
  assert.equal(scan.uses, "VanillaIceCube/infrastructure/.github/workflows/gate-codeql.yml@main");
  assert.equal(scan.permissions["security-events"], "write");
  assert.deepEqual(workflow.on.push, { branches: ["main"] });
  assert.equal(scan.if, "github.event_name == 'push' || github.event_name == 'schedule' || inputs.scan_only");
  const ci = YAML.parse(fs.readFileSync(path.join(__dirname, "../../workflows/ci-orchestrator.yml"), "utf8"));
  assert.deepEqual(scan.with, { languages_in_tree: true });
  assert.equal(scan.uses, ci.jobs.codeql.uses);
  assert.deepEqual(scan.with, ci.jobs.codeql.with);
});
