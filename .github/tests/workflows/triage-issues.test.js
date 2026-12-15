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

test("intake runs trusted code on main and limits model credentials to the intake step", () => {
  const { intake } = workflow.jobs;
  assert.equal(intake.if, "vars.AGENT_HUB_ISSUE_TRIAGE_ENABLED == 'true' && " +
    "github.repository_owner == 'VanillaIceCube' && github.ref == 'refs/heads/main'");
  const checkouts = intake.steps.filter(step => step.uses?.startsWith("actions/checkout@"));
  assert.deepEqual(checkouts.map(step => step.with.repository), ["${{ job.workflow_repository }}", "VanillaIceCube/infrastructure"]);
  assert.equal(checkouts[0].with.ref, "${{ job.workflow_sha }}");
  for (const step of checkouts) assert.equal(step.with["persist-credentials"], false);
  const route = intake.steps.find(step => step.id === "route");
  assert.equal(route.if, "github.event_name == 'issues'");
  assert.equal(route.uses, "./.github/actions/triage-issues");
  assert.deepEqual(route.with, { operation: "route", project_token: "${{ secrets.JUDEVERSE_PROJECT_TOKEN }}" });
  const entry = intake.steps.at(-1);
  assert.equal(entry.if, "github.event_name == 'workflow_dispatch' || steps.route.outputs.triage == 'true'");
  assert.equal(entry.uses, route.uses);
  assert.equal(checkouts[1].with.path, "policy");
  assert.equal(checkouts[1].with.ref, "main");
  assert.deepEqual(entry.with, {
    operation: "triage",
    project_token: "${{ secrets.JUDEVERSE_PROJECT_TOKEN }}",
    issue_number: "${{ github.event.issue.number || github.event.inputs.number }}",
    app_id: "${{ vars.CLERK_KENT_APP_ID }}",
    private_key: "${{ secrets.CLERK_KENT_PRIVATE_KEY }}",
    openai_api_key: "${{ secrets.CLERK_KENT_OPENAI_API_KEY }}",
    openai_project_id: "${{ vars.OPENAI_REVIEWERS_PROJECT_ID }}",
    model: "${{ vars.CLERK_KENT_MODEL }}",
  });
  assert.doesNotMatch(JSON.stringify(intake.steps.slice(0, -1)), /CLERK_KENT_|OPENAI_PROJECT_ID/);
});
