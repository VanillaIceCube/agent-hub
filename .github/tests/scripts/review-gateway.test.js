"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { control, openLedger, inference, settle, gateway } = require("../../scripts/review-gateway");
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

test("shared head limits forbid circular delegation, duplicate replies and a third human answer", t => {
  const { session } = fixture(t);
  const code = session(), security = session("security");
  code.call("claim", { kind: "ask", to: "security", key: "a".repeat(64) });
  assert.throws(() => security.call("claim", { kind: "ask", to: "code", key: "b".repeat(64) }));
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

test("only one addressed specialist can consume the consultation for a PR head", t => {
  const { session } = fixture(t);
  const code = session(), security = session("security"), build = session("build");
  const key = "f".repeat(64);
  code.call("claim", { kind: "ask", to: "security", key });
  security.call("ready");
  build.call("ready");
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
  code.call("claim", { kind: "ask", to: "security", key });
  code.call("record", { kind: "ask", key, comment: 8, digest: "b".repeat(64) });
  security.call("ready");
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
