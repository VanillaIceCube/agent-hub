"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const YAML = require("yaml");

const workflow = YAML.parse(fs.readFileSync(path.join(__dirname, "../../workflows/ci-auto-merge.yml"), "utf8"));

test("only a completed CI run can invoke the shared Dependabot policy", () => {
  const ci = YAML.parse(fs.readFileSync(path.join(__dirname, "../../workflows/ci-orchestrator.yml"), "utf8"));
  assert.deepEqual(workflow.on, { workflow_run: { workflows: [ci.name, "CI · Orchestrator"], types: ["completed"] } });
  assert.deepEqual(workflow.permissions, { contents: "read" });
  const policy = workflow.jobs["dependabot-auto-merge"];
  assert.equal(policy.uses, "VanillaIceCube/infrastructure/.github/workflows/ci-auto-merge.yml@main");
  assert.deepEqual(policy.permissions, {
    actions: "read", checks: "write", contents: "write", "pull-requests": "write", "vulnerability-alerts": "read",
  });
});
