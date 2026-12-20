"use strict";

const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");
const YAML = require("yaml");

test("round artifacts are isolated and only the exchange script receives the gateway key", () => {
  const action = YAML.parse(fs.readFileSync(path.join(__dirname, "../../actions/exchange-review/action.yml"), "utf8"));
  const steps = action.runs.steps;
  const exchange = steps.find(s => s.id === "exchange");
  assert.match(exchange.with.script, /exchange-review\.js/);
  assert.equal(exchange.env.ROUND, "${{ inputs.round }}");
  assert.equal(exchange.env.TASK_DIGEST, "${{ inputs.digest }}");
  assert.equal(exchange.env.REVIEW_KEY, "${{ inputs.review_key }}");
  assert.doesNotMatch(JSON.stringify(steps.filter(s => s !== exchange)), /inputs.review_key/);
  const previous = steps.filter(s => s.if === "inputs.digest != ''");
  assert.equal(previous.length, 2);
  assert.ok(previous.every(s => s.with.name.endsWith("-r${{ inputs.previous }}")));
  assert.equal(steps.at(-1).if, "steps.exchange.outputs.digest != ''");
  assert.ok(steps.at(-1).with.name.endsWith("-r${{ inputs.round }}"));
});

test("a replayed decision cannot seed a new discussion", async () => {
  const { exchange } = require("../../actions/exchange-review/exchange-review");
  for (const env of [{ ROUND: "1", TASK_DIGEST: "foreign" }, { ROUND: "4" }, { ROUND: "0" }]) {
    await assert.rejects(exchange({}, env), /Invalid round/);
  }
});
