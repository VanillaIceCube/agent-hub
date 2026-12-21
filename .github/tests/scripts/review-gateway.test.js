"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { control, openLedger, inference, settle, gateway, validatePolicy } = require("../../scripts/review-gateway");
const target = { repository: "VanillaIceCube/agent-hub", id: 1474964210, base: "a".repeat(40), head: "b".repeat(40),
  pr: 17, run: 82, attempt: 1 };
const caps = { perRun: 120, perRole: 150, day: 200, month: 300, ceiling: 10 };
const model = "gpt-6-luna";
const response = { model, status: "completed", service_tier: "default", usage: {
  input_tokens: 42, output_tokens: 9, input_tokens_details: { cached_tokens: 2 }, output_tokens_details: { reasoning_tokens: 5 },
} };
function fixture(t) {
  const db = openLedger(":memory:");
  t.after(() => db.close());
  const policy = { enabled: true, expires: Date.now() + 600000, repositories: [target.repository],
    model, modes: ["standard", "preview", "reply"], standard: caps, preview: caps, reply: caps,
    keys: { code: { openai: "fixture" } }, outputTokens: 100 };
  const session = (role = "code", run = 82, mode = "standard") => {
    const id = role + "." + run + ".1";
    const call = (action, data = {}) => control(db, policy, id, role, action, data);
    call("begin", { mode, role, started: Date.now(), target: { ...target, run }, run, attempt: 1 });
    return { call, id, role, db, policy };
  };
  return { db, policy, session };
}

test("model and detector calls share one allowance, partial accounting freezes the session", async t => {
  const { session } = fixture(t);
  const s = session();
  const send = async () => new Response("data: " + JSON.stringify({ type: "response.completed", response }) + "\n\n");
  for (let i = 0; i < 12; i++) await inference({ ...s, data: { model, input: String(i) }, send });
  await assert.rejects(inference({ ...s, data: { model, input: "extra" }, send: assert.fail }), /denied/);
  assert.equal(s.call("finish").reservedMicroUSD, 120);
  const pending = session("code", 84);
  await assert.rejects(inference({ ...pending, data: { model }, send: async () => new Response("") }));
  assert.throws(() => pending.call("finish"));
  assert.throws(() => pending.call("reserve", { fingerprint: "next" }));
});

test("preflight rejects unsupported models, hosted tools and unapproved modes", async t => {
  const { session, policy } = fixture(t);
  const s = session();
  for (const data of [{ model: "other" }, { model, tools: [{ type: "web_search" }] }, { model, background: true }]) {
    await assert.rejects(inference({ ...s, data, send: assert.fail }), /denied/);
  }
  assert.throws(() => session("code", 83, "deep"));
  session("code", 83, "preview");
  assert.throws(() => session("build", 84, "preview"));
  policy.enabled = false;
  assert.throws(() => s.call("reserve", { fingerprint: "new" }));
});

test("aggregate, persona and per-run caps are checked before dispatch", t => {
  for (const field of ["perRole", "perRun", "day", "month"]) {
    const { session, db, policy } = fixture(t);
    policy.standard = { ...caps, [field]: 10 };
    const first = session();
    const { entry } = first.call("reserve", { fingerprint: "first" });
    settle(db, entry, response, policy);
    const second = field === "perRun" ? first : session(field === "perRole" ? "code" : "build", 83);
    assert.throws(() => second.call("reserve", { fingerprint: "second" }));
  }
});

function question(key, to = "security", extra = {}) {
  return { kind: "ask", key, to, turn: 1, parent: null, transfer: true, material: true,
    location: "e".repeat(64), ...extra };
}

test("shared head limits forbid circular delegation, duplicate replies and a third human answer", t => {
  const { session } = fixture(t);
  const code = session(), security = session("security");
  code.call("claim", question("a".repeat(64)));
  assert.throws(() => security.call("claim", question("b".repeat(64), "code")));
  const human = session("code", 83, "reply");
  const claim = key => human.call("claim", { kind: "reply", key: key.repeat(64) });
  claim("a");
  assert.throws(() => claim("a"));
  claim("b");
  assert.throws(() => claim("c"));
});

test("triage reserves against the shared ledger but cannot access PR collaboration", t => {
  const { policy, db, session } = fixture(t);
  policy.triage = { ...caps, day: 10 };
  policy.standard = { ...caps, day: 10 };
  policy.modes.push("triage");
  const begin = { mode: "triage", role: "issues", started: Date.now(), run: 18, attempt: 1,
    target: { ...target, run: 18, digest: "d".repeat(64) } };
  const call = (action, data) => control(db, policy, "issues.18.1", "issues", action, data);
  assert.throws(() => call("begin", { ...begin, mode: "standard" }));
  assert.throws(() => call("begin", { ...begin, target: { ...begin.target, id: 123 } }));
  call("begin", begin);
  assert.throws(() => call("ready"));
  const { entry } = call("reserve", { fingerprint: "classification" });
  settle(db, entry, response, policy);
  assert.equal(call("finish").calls, 1);
  assert.throws(() => session().call("reserve", { fingerprint: "review" }));
});

test("only the addressed specialist can reserve a batch once per round", t => {
  const { session } = fixture(t);
  const code = session(), security = session("security"), build = session("build");
  const key = "f".repeat(64);
  code.call("claim", question(key));
  security.call("ready", { turn: 1 });
  build.call("ready", { turn: 1 });
  assert.throws(() => security.call("consultation"));
  code.call("record", { kind: "ask", key, comment: 12, digest: "1".repeat(64) });
  assert.throws(() => build.call("consultation"));
  assert.equal(security.call("consultation").granted, true);
  assert.equal(security.call("consultation").granted, false);
});

test("the HTTP boundary only reserves a consultation and never sends an extra direct request", async t => {
  const { db, policy, session } = fixture(t);
  const code = session(), security = session("security");
  const key = "a".repeat(64);
  code.call("claim", question(key));
  code.call("record", { kind: "ask", key, comment: 8, digest: "b".repeat(64) });
  security.call("ready", { turn: 1 });
  const token = "s".repeat(40);
  policy.keys.security = { gateway: token };
  const server = gateway(db, policy);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const post = route => fetch("http://127.0.0.1:" + server.address().port + "/" + route, {
    method: "POST", headers: { Authorization: "Bearer " + token + ".82.1" }, body: "{}",
  });
  assert.deepEqual(await (await post("consultation")).json(), { granted: true });
  assert.deepEqual(await (await post("consultation")).json(), { granted: false });
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM calls").get().count, 0);
});

test("ten questions and answers are shared across reruns and readiness is isolated by attempt", t => {
  const { session, db } = fixture(t);
  let count = 0;
  for (let run = 82; run < 85; run++) {
    const code = session("code", run), security = session("security", run);
    assert.equal(security.call("discussion").slots.length, 0);
    for (let n = 0; n < (run === 82 ? 4 : 3); n++) {
      const key = String(++count).padStart(64, "0");
      code.call("claim", question(key));
      code.call("record", { kind: "ask", key, comment: count, digest: key });
    }
    if (count === 10) assert.throws(() => code.call("claim", question("f".repeat(64))));
    assert.equal(code.call("ready", { turn: 1 }).ready, 1);
    assert.equal(security.call("ready", { turn: 1 }).ready, 2);
    assert.equal(security.call("consultation").granted, true);
    for (const { key } of security.call("discussion").slots) {
      security.call("claim", { kind: "answer", key });
      security.call("record", { kind: "answer", key, digest: key, comment: count + 10 });
      assert.throws(() => security.call("claim", { kind: "answer", key }));
    }
    assert.throws(() => security.call("ready", { turn: 3 }));
    security.call("ready", { turn: 2 });
    security.call("ready", { turn: 3 });
    assert.throws(() => security.call("ready", { turn: 4 }));
  }
  const again = session("code", 86);
  assert.throws(() => again.call("claim", question("f".repeat(64))));
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM slots WHERE kind='answer'").get().n, 10);
});

test("a seventh specialist batch and a fourth round are refused across the team", t => {
  const { session } = fixture(t);
  const roles = ["code", "security", "build"];
  for (let i = 0; i < 3; i++) {
    const team = roles.map(role => session(role, 82 + i));
    for (let j = 0; j < 3; j++) {
      const key = String(i * 3 + j).repeat(64);
      team[j].call("claim", question(key, roles[(j + 1) % 3], { transfer: false }));
      team[j].call("record", { kind: "ask", key, digest: key, comment: i * 3 + j + 1 });
    }
    for (const member of team) {
      member.call("ready", { turn: 1 });
      assert.equal(member.call("consultation").granted, i < 2);
    }
  }
  assert.throws(() => session("code", 85).call("claim", question("9".repeat(64))));
});

test("direct and indirect delegation cycles and duplicate questions are blocked", t => {
  const { session } = fixture(t);
  const code = session(), security = session("security"), build = session("build");
  code.call("claim", question("a".repeat(64)));
  assert.throws(() => code.call("claim", question("a".repeat(64), "build")));
  security.call("claim", question("b".repeat(64), "build"));
  assert.throws(() => build.call("claim", question("c".repeat(64), "code")));
  build.call("claim", question("c".repeat(64), "code", { transfer: false }));
  build.call("ready", { turn: 1 });
  assert.throws(() => build.call("claim", question("d".repeat(64), "security",
    { turn: 2, transfer: false, parent: "b".repeat(64) })));
});

test("a later attempt cannot record another run's reserved GitHub comment", t => {
  const { session } = fixture(t);
  const first = session(), later = session("code", 83);
  const key = "c".repeat(64);
  first.call("claim", question(key));
  const receipt = { kind: "ask", key, comment: 42, digest: key };
  assert.throws(() => later.call("record", receipt));
  first.call("record", receipt);
  assert.equal(first.call("discussion").slots.length, 1);
  assert.deepEqual(later.call("discussion").slots, []);
});

function operatorPolicy() {
  return {
    enabled: true, expires: Date.now() + 60000, database: path.resolve("ledger.sqlite"),
    project: "example", model, outputTokens: 100, repositories: [target.repository],
    modes: ["preview"], preview: caps, keys: { code: { gateway: "a".repeat(40), openai: "upstream" } },
  };
}

test("startup checks the entire operator policy before accepting requests", () => {
  const policy = operatorPolicy();
  validatePolicy(policy);
  const standard = { ...policy, standard: caps, modes: ["preview", "standard"] };
  assert.throws(() => validatePolicy(standard));
  standard.keys.build = { gateway: "b".repeat(40), openai: "build" };
  standard.keys.security = { gateway: "s".repeat(40), openai: "security" };
  validatePolicy(standard);
  for (const override of [
    { enabled: "true" }, { expires: 1 }, { database: ":memory:" }, { model: "other" }, { outputTokens: 0 },
    { repositories: target.repository }, { repositories: ["other/agent-hub"] }, { modes: "preview" },
    { modes: ["unknown"] }, { modes: ["triage"], triage: caps }, { preview: { ...caps, ceiling: 0 } },
    { preview: { ...caps, perRun: 1 } }, { standard: { ...caps, day: 123 } },
    { keys: { ...standard.keys, build: standard.keys.code } },
    { keys: { ...standard.keys, build: { gateway: "b".repeat(40), openai: standard.keys.code.gateway } } },
  ]) assert.throws(() => validatePolicy({ ...standard, ...override }));
});

test("offline policy check creates no database and redacts malformed input", t => {
  const dir = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "review-policy-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "policy.json");
  const database = path.join(dir, "ledger.sqlite");
  const run = () => require("node:child_process").spawnSync(process.execPath,
    [require.resolve("../../scripts/review-gateway"), "--check"],
    { env: { ...process.env, REVIEW_POLICY: file }, encoding: "utf8", timeout: 5000 });
  fs.writeFileSync(file, JSON.stringify({ ...operatorPolicy(), database }));
  const valid = run();
  assert.equal(valid.status, 0, valid.stderr);
  assert.equal(fs.existsSync(database), false);
  fs.writeFileSync(file, "credential-example");
  const invalid = run();
  assert.equal(invalid.status, 1);
  assert.doesNotMatch(invalid.stdout + invalid.stderr, /credential-example/);
});
