"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const YAML = require("yaml");

test("robo-cop uses the shared investigation and publishes under its own identity", () => {
  const flow = YAML.parse(fs.readFileSync(path.join(__dirname, "../../workflows/review-security.yml"), "utf8"));
  const { investigate, review } = flow.jobs;
  assert.equal(flow.name, "Review · Security · RoboCop");
  assert.equal(investigate.name, "Investigate with RoboCop");
  const run = investigate.steps.at(-1);
  const deliver = review.steps.at(-1);
  assert.equal(run.with.reviewer, "robo-cop");
  assert.equal(deliver.with.reviewer, run.with.reviewer);
  assert.equal(run.with.model_key, "${{ secrets.ROBOCOP_OPENAI_API_KEY }}");
  assert.equal(deliver.with.app_id, "${{ vars.ROBOCOP_APP_ID }}");
  assert.equal(deliver.with.private_key, "${{ inputs.publish && secrets.ROBOCOP_PRIVATE_KEY || '' }}");
  assert.equal(flow.permissions["security-events"], "read");
  assert.equal(review.name, "RoboCop security review");
});
