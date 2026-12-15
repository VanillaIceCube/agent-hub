"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const YAML = require("yaml");

const workflow = YAML.parse(fs.readFileSync(path.join(__dirname, "../../workflows/triage-project.yml"), "utf8"));

test("issue events and manual runs by number reach the shared project workflow", () => {
  assert.deepEqual(Object.keys(workflow.on).sort(), ["issues", "workflow_dispatch"]);
  assert.deepEqual(workflow.on.issues.types, ["opened", "reopened"]);
  const { inputs } = workflow.on.workflow_dispatch;
  assert.deepEqual(Object.keys(inputs), ["number"]);
  assert.equal(inputs.number.required, true);
  const job = workflow.jobs["add-issue"];
  assert.equal(job.if, "github.repository == 'VanillaIceCube/agent-hub'");
  assert.equal(job.uses, "VanillaIceCube/infrastructure/.github/workflows/triage-project.yml@main");
  assert.deepEqual(job.secrets, {
    JUDEVERSE_PROJECT_TOKEN: "${{ secrets.JUDEVERSE_PROJECT_TOKEN }}",
    CLERK_KENT_PRIVATE_KEY: "${{ secrets.CLERK_KENT_PRIVATE_KEY }}",
    CLERK_KENT_OPENAI_API_KEY: "${{ secrets.CLERK_KENT_OPENAI_API_KEY }}",
  });
});
