"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const YAML = require("yaml");

test("lint-eastwood uses the shared investigation and publishes under its own identity", () => {
  const flow = YAML.parse(fs.readFileSync(path.join(__dirname, "../../workflows/review-build.yml"), "utf8"));
  const { investigate, review } = flow.jobs;
  assert.equal(flow.name, "Review · Build · Lint Eastwood");
  assert.equal(investigate.name, "Investigate with Lint Eastwood");
  const run = investigate.steps.at(-1);
  const deliver = review.steps.at(-1);
  assert.equal(run.with.reviewer, "lint-eastwood");
  assert.equal(deliver.with.reviewer, run.with.reviewer);
  assert.equal(run.with.model_key, "${{ secrets.LINT_EASTWOOD_OPENAI_API_KEY }}");
  assert.equal(deliver.with.app_id, "${{ vars.LINT_EASTWOOD_APP_ID }}");
  assert.equal(deliver.with.private_key, "${{ inputs.publish && secrets.LINT_EASTWOOD_PRIVATE_KEY || '' }}");
  assert.equal(flow.permissions["security-events"], undefined);
  assert.equal(review.name, "Lint Eastwood build sheriff review");
});
