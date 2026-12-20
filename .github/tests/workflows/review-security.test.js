"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const YAML = require("yaml");
const workflow = YAML.parse(fs.readFileSync(path.join(__dirname, "../../workflows/review-security.yml"), "utf8"));
const { steps } = workflow.jobs.evidence;
const snapshot = steps.find(step => step.id === "snapshot");

test("security evidence is prepared independently before Codex starts", () => {
  assert.equal(snapshot.env.ROLE, "security");
  assert.equal(snapshot.env.TRUNCATED, "${{ steps.pr-diff.outputs.truncated }}");
  assert.equal(snapshot.env.REVIEW_INPUTS, "${{ toJSON(inputs) }}");
  assert.equal(steps.find(step => step.id === "app-token").with["permission-pull-requests"], "read");
  assert.equal(workflow.jobs.draft.needs, "evidence");
  const scanner = steps.find(step => step.id === "security-evidence");
  for (const key of Object.keys(workflow.on.workflow_call.inputs).filter(k => k !== "publish")) {
    assert.ok(scanner.env[key.toUpperCase()].includes("inputs." + key));
  }
  assert.equal(snapshot.env.CODEQL_OK, "${{ steps.security-evidence.outputs.result }}");
  const publish = workflow.jobs.review.steps.find(step => step.uses === "./.github/actions/publish-ai-review");
  assert.equal(publish.with.codeql_approval_eligible, "${{ needs.evidence.outputs.codeql }}");
});
