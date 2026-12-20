"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const YAML = require("yaml");
const workflow = YAML.parse(fs.readFileSync(path.join(__dirname, "../../workflows/review-build.yml"), "utf8"));
const { steps } = workflow.jobs.evidence;
const snapshot = steps.find(step => step.id === "snapshot");

test("build evidence is prepared independently before Codex starts", () => {
  assert.equal(snapshot.env.ROLE, "build");
  assert.equal(snapshot.env.TRUNCATED, "${{ steps.pr-diff.outputs.truncated }}");
  assert.equal(snapshot.env.REVIEW_INPUTS, "${{ toJSON(inputs) }}");
  assert.equal(steps.find(step => step.id === "app-token").with["permission-pull-requests"], "read");
  assert.equal(workflow.jobs.draft.needs, "evidence");
  for (const input of ["test_result", "lint_result", "test_evidence", "lint_evidence"]) {
    assert.equal(workflow.on.workflow_call.inputs[input].type, "string");
  }
});
