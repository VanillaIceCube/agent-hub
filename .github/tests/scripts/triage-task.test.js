"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const { temporaryDirectory } = require("../../../agents/shared/tests/fixtures/temporary-directory");
const { plan } = require("../../../agents/clerk-kent/tests/fixtures/site");
const { load, instructions, decision, main, writeTask, readDecision } = require("../../scripts/triage-task");

test("a triage result is bound to the exact caller, role, workflow, run, attempt and input", async t => {
  const previous = process.cwd();
  t.after(() => process.chdir(previous));
  const dir = temporaryDirectory(t);
  process.chdir(dir);
  const env = { GITHUB_OUTPUT: path.join(dir, "outputs"), GITHUB_REPOSITORY: "VanillaIceCube/agent-hub",
    GITHUB_REPOSITORY_ID: "1474964210", IMPLEMENTATION: "b".repeat(40), GITHUB_RUN_ID: "43",
    GITHUB_RUN_ATTEMPT: "1", ROLE: "issues" };
  const evidence = { input: { candidates: [] } };
  writeTask(env, evidence);
  env.TASK_DIGEST = fs.readFileSync(env.GITHUB_OUTPUT, "utf8").trim().split("=")[1];
  const task = load("task.json", env);
  assert.equal(instructions(task).schema.properties.parent.maximum, 0);
  for (const changed of [{ IMPLEMENTATION: "c".repeat(40) }, { GITHUB_RUN_ID: 42 }, { GITHUB_RUN_ATTEMPT: 2 },
    { GITHUB_REPOSITORY: "other/notoli" }, { ROLE: "alerts" }, { TASK_DIGEST: "" }]) {
    assert.throws(() => load("task.json", { ...env, ...changed }));
  }
  for (const bad of [{ ...plan, parent: 1 }, { ...plan, body: "extra" }, { ...plan, priority: null }]) {
    assert.throws(() => decision(task, bad));
  }
  fs.mkdirSync("evidence");
  fs.mkdirSync("candidate");
  fs.renameSync("task.json", "evidence/task.json");
  await main("verify", env);
  const input = { INPUT_CANDIDATE: JSON.stringify(plan) };
  await main("submit", input);
  await assert.rejects(main("submit", input), /EEXIST/);
  fs.renameSync("decision.json", "candidate/decision.json");
  assert.deepEqual(readDecision(env), { evidence, plan });
  const metered = { ...env, REVIEW_GATEWAY_HOST: "budget.example.org", REVIEW_KEY: "t".repeat(42) };
  const routes = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    routes.push(url);
    assert.equal(options.headers.Authorization, "Bearer " + metered.REVIEW_KEY + ".43.1");
    if (url.endsWith("/begin")) {
      const request = JSON.parse(options.body);
      assert.equal(request.mode, "triage");
      assert.equal(request.target.digest, env.TASK_DIGEST);
      assert.equal(request.role, "issues");
    }
    return Response.json({ calls: 3, reservedMicroUSD: 30 });
  });
  fs.copyFileSync("evidence/task.json", "task.json");
  await main("begin", metered);
  await main("finish", metered);
  assert.deepEqual(routes, ["https://budget.example.org/begin", "https://budget.example.org/finish"]);
  fs.writeFileSync("candidate/decision.json", JSON.stringify({ plan, digest: "wrong" }));
  assert.throws(() => readDecision(env), /Foreign/);
});

test("the agent can only partition anonymous indices once", () => {
  const task = { role: "alerts", evidence: { records: [{ index: 1 }, { index: 2 }] } };
  assert.match(instructions(task).instructions, /opaque security records/);
  for (const groups of [[], [[1]], [[1], [1, 2]], [[2, 3]], [[], [1, 2]]]) {
    assert.throws(() => decision(task, { groups }));
  }
  assert.deepEqual(decision(task, { groups: [[2, 1]] }).groups, [[2, 1]]);
});

test("specialists answer only the bounded set of questions in order", () => {
  const task = { role: "security", evidence: { turn: 1, questions: [{ body: "Is authorization checked?", offer: null }] } };
  assert.match(instructions(task).instructions, /RoboCop/);
  const answer = { decision: "unknown", text: "No authorization evidence." };
  assert.deepEqual(decision(task, [answer]), [answer]);
  for (const invalid of [[], [answer, answer], [{ ...answer, decision: "approve" }], [{ ...answer, text: "<!-- injected -->" }]]) {
    assert.throws(() => decision(task, invalid));
  }
});

test("specialists may clarify or delegate once per answer before the last round", () => {
  const task = { role: "security", evidence: { turn: 2, questions: Array(10).fill({ body: "What is checked?", offer: null }) } };
  const followup = { kind: "ask", to: "code", material: true, text: "Where is the check?" };
  const answers = Array(10).fill({ decision: "unknown", text: "No guard visible.", followup });
  assert.deepEqual(decision(task, answers), answers);
  for (const invalid of [{ to: "security" }, { kind: "restart" }, { path: "x" }, { text: "<!-- marker -->" }]) {
    assert.throws(() => decision(task, answers.map(a => ({ ...a, followup: { ...followup, ...invalid } }))));
  }
  task.evidence.turn = 3;
  assert.throws(() => decision(task, answers));
});
