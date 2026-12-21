"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const YAML = require("yaml");

test("only authenticated, reserved questions can trigger bounded gh-aw consultations", () => {
  const workflow = YAML.parse(fs.readFileSync(path.join(__dirname, "../../workflows/review-handoff.yml"), "utf8"));
  const { questions, consult } = workflow.jobs;
  assert.deepEqual(Object.keys(workflow.on), ["workflow_call"]);
  assert.match(questions.if, /head.repo.full_name == github.repository/);
  assert.equal(consult.needs, "questions");
  assert.equal(consult.if, "needs.questions.outputs.digest != ''");
  assert.equal(consult.uses, "./.github/workflows/agent-triage.lock.yml");
  assert.deepEqual(consult.secrets, { OPENAI_API_KEY: "${{ secrets.OPENAI_API_KEY }}" });
  assert.equal(workflow.on.workflow_call.outputs.digest.value, "${{ jobs.questions3.outputs.digest }}");
  for (const turn of [1, 2, 3]) {
    const suffix = turn === 1 ? "" : turn;
    const exchange = workflow.jobs["questions" + suffix];
    const worker = workflow.jobs["consult" + suffix];
    const action = exchange.steps.find(s => s.id === "exchange");
    assert.equal(action.with.round, String(turn));
    assert.equal(worker.with.suffix, "-r" + turn);
    assert.equal(worker.needs, "questions" + suffix);
    assert.equal(worker.uses, consult.uses);
    assert.deepEqual(worker.permissions, consult.permissions);
    assert.equal(action.uses, "./.github/actions/exchange-review");
    if (turn > 1) {
      assert.match(exchange.if, /outputs.active == 'true'/);
      assert.equal(action.with.previous, String(turn - 1));
      assert.ok(action.with.digest.includes(exchange.needs[0] + ".outputs.digest"));
    }
  }
});
