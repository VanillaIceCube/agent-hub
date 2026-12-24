"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const YAML = require("yaml");

test("clerk-kent uses the shared investigation and publishes under its own identity", () => {
  const flow = YAML.parse(fs.readFileSync(path.join(__dirname, "../../workflows/review-bookkeeping.yml"), "utf8"));
  const { investigate, review } = flow.jobs;
  assert.equal(flow.name, "Review · Bookkeeping · Clerk Kent");
  assert.equal(investigate.name, "Investigate with Clerk Kent");
  const run = investigate.steps.at(-1);
  const deliver = review.steps.at(-1);
  assert.equal(run.with.reviewer, "clerk-kent");
  assert.equal(deliver.with.reviewer, run.with.reviewer);
  assert.equal(run.with.model_key, "${{ secrets.CLERK_KENT_OPENAI_API_KEY }}");
  assert.equal(deliver.with.app_id, "${{ vars.CLERK_KENT_APP_ID }}");
  assert.equal(deliver.with.private_key, "${{ secrets.CLERK_KENT_PRIVATE_KEY }}");
  assert.doesNotMatch(JSON.stringify(investigate), /PRIVATE_KEY|PROJECT_TOKEN/);
  assert.match(deliver.with.project_token, /user.login == github.repository_owner.*!github.event.pull_request.draft.*github.base_ref == 'main'/);
  assert.equal(deliver.with.record_hash, "${{ needs.investigate.outputs.record_hash }}");
  assert.equal(flow.permissions["security-events"], "read");
  assert.equal(review.name, "Clerk Kent bookkeeping review");
});
