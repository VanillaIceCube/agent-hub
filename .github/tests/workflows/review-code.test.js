"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const YAML = require("yaml");
const workflow = YAML.parse(fs.readFileSync(path.join(__dirname, "../../workflows/review-code.yml"), "utf8"));
const { steps } = workflow.jobs.evidence;
const snapshot = steps.find(step => step.id === "snapshot");

test("code evidence is prepared independently before Codex starts", () => {
  assert.equal(snapshot.env.ROLE, "code");
  assert.equal(snapshot.env.TRUNCATED, "${{ steps.pr-diff.outputs.truncated }}");
  assert.equal(snapshot.env.REVIEW_INPUTS, "${{ toJSON(inputs) }}");
  assert.equal(steps.find(step => step.id === "app-token").with["permission-pull-requests"], "read");
  assert.equal(workflow.jobs.draft.needs, "evidence");
  assert.equal(snapshot.env.UPDATED_DEPENDENCIES_JSON, "${{ steps.dependabot-metadata.outputs.updated-dependencies-json }}");
  assert.match(snapshot.env.MAJOR, /semver-major/);
  assert.ok(steps.some(step => step.with?.script?.includes("writeUpstreamMajorUpgradeEvidence")));
  assert.ok(steps.some(step => step.with?.script?.includes("get-auto-merge-evidence")));
});
