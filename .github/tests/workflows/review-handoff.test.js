"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const YAML = require("yaml");

test("only authenticated, reserved questions can trigger one bounded gh-aw consultation", () => {
  const workflow = YAML.parse(fs.readFileSync(path.join(__dirname, "../../workflows/review-handoff.yml"), "utf8"));
  const { questions, consult } = workflow.jobs;
  assert.deepEqual(Object.keys(workflow.on), ["workflow_call"]);
  assert.match(questions.if, /head.repo.full_name == github.repository/);
  assert.equal(questions.steps.find(s => s.id === "exchange").env.HANDOFF, "true");
  assert.equal(consult.needs, "questions");
  assert.equal(consult.if, "needs.questions.outputs.digest != ''");
  assert.equal(consult.uses, "./.github/workflows/codex-triage.lock.yml");
  assert.deepEqual(consult.secrets, { TRIAGE_KEY: "${{ secrets.REVIEW_KEY }}" });
  assert.equal(workflow.on.workflow_call.outputs.digest.value, "${{ jobs.questions.outputs.digest }}");
});
