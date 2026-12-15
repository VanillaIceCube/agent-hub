"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const YAML = require("yaml");

const workflow = YAML.parse(fs.readFileSync(path.join(__dirname, "../../workflows/review-build.yml"), "utf8"));

test("the build reviewer passes both diagnostic logs to Lint Eastwood and skips incomplete diffs", () => {
  const { steps } = workflow.jobs.review;
  const context = steps.find(step => step.uses === "./.github/actions/write-review-context");
  const request = steps.find(step => step.id === "openai");
  assert.equal(context.if, "steps.pr-diff.outputs.truncated != 'true'");
  assert.equal(request.if, context.if);
  for (const gate of ["lint", "test"]) {
    const name = gate.toUpperCase();
    assert.equal(context.env[name + "_RESULT"], "${{ inputs." + gate + "_result || 'unknown' }}");
    assert.equal(context.env[name + "_EVIDENCE"], "${{ inputs." + gate + "_evidence || '{}' }}");
  }
  assert.equal(request.with.api_key, "${{ secrets.LINT_EASTWOOD_OPENAI_API_KEY }}");
  assert.equal(request.with.diff_path, context.with.context_path);
});
