"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { readPrompts } = require("../../core/scripts/prompts");

test("each agent owns exactly one system prompt at its root", () => {
  const root = path.resolve(__dirname, "../../..");
  const agents = fs.readdirSync(root, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && entry.name !== "shared");
  for (const agent of agents) {
    const cwd = path.join(root, agent.name);
    assert.deepEqual(fs.globSync("**/system.md", { cwd }), ["system.md"], agent.name);
  }
});

test("RoboCop uses the same identity in both jobs and each gets only its task", () => {
  const repo = "VanillaIceCube/notoli";
  const review = readPrompts("robo-cop", "review", repo);
  const triage = readPrompts("robo-cop", "triage", repo);
  assert.equal(review.system, triage.system);
  assert.ok(review.system.includes(repo));
  assert.doesNotMatch(review.system, /"alert_refs"|approval_eligible/);
  assert.match(review.task, /approval_eligible/);
  assert.match(triage.task, /"alert_refs"/);
  assert.doesNotMatch(triage.task, /approval_eligible/);
});

test("invalid prompt paths and missing repository context fail before requesting a model", () => {
  assert.throws(() => readPrompts("../robo-cop", "review"), /Invalid agent/);
  assert.throws(() => readPrompts("robo-cop", "../review"), /Invalid agent/);
  assert.throws(() => readPrompts("robo-cop", "triage"), /Missing repository/);
});
