"use strict";

const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");
const YAML = require("yaml");

test("round artifacts are isolated from model credentials", () => {
  const action = YAML.parse(fs.readFileSync(path.join(__dirname, "../../actions/exchange-review/action.yml"), "utf8"));
  const steps = action.runs.steps;
  const exchange = steps.find(s => s.id === "exchange");
  assert.match(exchange.with.script, /exchange-review\.js/);
  assert.equal(exchange.env.ROUND, "${{ inputs.round }}");
  assert.equal(exchange.env.TASK_DIGEST, "${{ inputs.digest }}");
  assert.doesNotMatch(JSON.stringify(action), /OPENAI_API_KEY/);
  const signal = steps.find(s => s.with?.name?.startsWith("posted-"));
  assert.equal(signal.with.name, "posted-${{ github.run_attempt }}-r${{ inputs.round }}-${{ inputs.role }}");
  assert.ok(steps.indexOf(signal) < steps.indexOf(exchange));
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

test("readiness requires the current attempt, round and all roles, with a bounded wait", async () => {
  const { waitForPosts } = require("../../actions/exchange-review/exchange-review");
  const artifacts = ["posted-2-r1-code", "posted-2-r1-build", "posted-1-r1-security", "posted-2-r2-security"].map(name => ({ name }));
  const runtime = { context: { runId: 3 }, github: { rest: { actions: { listWorkflowRunArtifacts: async ({ page, per_page }) =>
    ({ data: { total_count: artifacts.length, artifacts: artifacts.slice((page - 1) * per_page, page * per_page) } }) } } } };
  const env = { SESSION: JSON.stringify({ target: { run: 3, attempt: 2 }, started: 0 }),
    GITHUB_RUN_ATTEMPT: "2", ROLE: "security", ROUND: "1" };
  let clock = 0;
  const poll = earlier => waitForPosts(runtime, env, earlier, async n => { clock += n; }, () => clock);
  await poll(true);
  assert.equal(clock, 0);
  await assert.rejects(poll(false), /expected round/);
  assert.equal(clock, 120000);
  artifacts.unshift(...Array(100).fill({ name: "posted-2-r1-security", expired: true }));
  artifacts.push({ name: "posted-2-r1-security" });
  await poll(false);
  env.GITHUB_RUN_ATTEMPT = "3";
  await assert.rejects(poll(false), /Unexpected discussion attempt/);
});
