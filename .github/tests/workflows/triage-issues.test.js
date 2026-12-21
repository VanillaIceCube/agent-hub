"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const YAML = require("yaml");

const workflow = YAML.parse(fs.readFileSync(
  path.join(__dirname, "../../workflows/triage-issues.yml"), "utf8",
));

test("intake uses the calling repository and serializes retries of its issue", () => {
  assert.deepEqual(Object.keys(workflow.on), ["workflow_call"]);
  assert.equal(workflow.on.workflow_call.inputs, undefined);
  assert.deepEqual(Object.keys(workflow.on.workflow_call.secrets).sort(), [
    "CLERK_KENT_OPENAI_API_KEY", "CLERK_KENT_PRIVATE_KEY", "JUDEVERSE_PROJECT_TOKEN",
  ]);
  assert.match(workflow.concurrency.group, /github\.repository.*github\.event\.issue\.number.*github\.event\.inputs\.number/);
  assert.equal(workflow.concurrency["cancel-in-progress"], false);
  assert.deepEqual(workflow.permissions, { contents: "read" });
});

test("intake runs trusted code on main and gives the board credential only to routing and publication", () => {
  const { intake } = workflow.jobs;
  assert.match(intake.if, /AGENT_HUB_ISSUE_TRIAGE_ENABLED/);
  assert.match(intake.if, /refs\/heads\/main/);
  const checkouts = intake.steps.filter(step => step.uses?.startsWith("actions/checkout@"));
  assert.deepEqual(checkouts.map(step => step.with.repository), ["${{ job.workflow_repository }}", "VanillaIceCube/infrastructure"]);
  assert.equal(checkouts[0].with.ref, "${{ job.workflow_sha }}");
  for (const step of checkouts) assert.equal(step.with["persist-credentials"], false);
  const route = intake.steps.find(step => step.id === "route");
  assert.equal(route.if, "github.event_name == 'issues'");
  assert.equal(route.uses, "./.github/actions/triage-issues");
  assert.deepEqual(route.with, { operation: "route", project_token: "${{ secrets.JUDEVERSE_PROJECT_TOKEN }}" });
  const prepare = intake.steps.find(step => step.id === "prepare");
  assert.equal(prepare.if, "github.event_name == 'workflow_dispatch' || steps.route.outputs.triage == 'true'");
  assert.equal(prepare.with.operation, "prepare");
  assert.equal(prepare.with.project_token, undefined);
  const { draft, publish } = workflow.jobs;
  assert.equal(draft.with.role, "issues");
  assert.equal(publish.steps.at(-1).with.operation, "triage");
  assert.equal(publish.steps.at(-1).with.project_token, "${{ secrets.JUDEVERSE_PROJECT_TOKEN }}");
  assert.equal(publish.steps.at(-1).with.private_key, "${{ secrets.CLERK_KENT_PRIVATE_KEY }}");
  assert.match(publish.if, /route == 'replay'/);
  assert.match(publish.if, /github.ref == 'refs\/heads\/main'/);
  assert.match(publish.if, /github.event_name == 'issues' \|\| github.event_name == 'workflow_dispatch'/);
  const code = publish.steps.find(step => step.uses?.startsWith("actions/checkout@"));
  assert.deepEqual(code.with, {
    repository: "VanillaIceCube/agent-hub", ref: "${{ job.workflow_sha }}", "persist-credentials": false,
  });
});
