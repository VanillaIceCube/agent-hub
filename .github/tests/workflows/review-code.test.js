"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const YAML = require("yaml");

test("obi-wan uses the shared investigation and publishes under its own identity", () => {
  const flow = YAML.parse(fs.readFileSync(path.join(__dirname, "../../workflows/review-code.yml"), "utf8"));
  const { investigate, review } = flow.jobs;
  assert.equal(flow.name, "Review · Code · Obi-Wan");
  assert.equal(investigate.name, "Investigate with Obi-Wan Code-nobi");
  const run = investigate.steps.at(-1);
  const deliver = review.steps.at(-1);
  assert.equal(run.with.reviewer, "obi-wan");
  assert.equal(deliver.with.reviewer, run.with.reviewer);
  assert.equal(run.with.model_key, "${{ secrets.OBI_WAN_OPENAI_API_KEY }}");
  assert.equal(deliver.with.app_id, "${{ vars.OBI_WAN_CODE_NOBI_APP_ID }}");
  assert.equal(deliver.with.private_key, "${{ inputs.publish && secrets.OBI_WAN_CODE_NOBI_PRIVATE_KEY || '' }}");
  assert.equal(flow.permissions["security-events"], "read");
  assert.equal(investigate.outputs.major, "${{ steps.investigate.outputs.major }}");
  assert.equal(deliver.with.major, "${{ needs.investigate.outputs.major }}");
  assert.equal(review.name, "Obi-Wan Code-nobi code review");
});
