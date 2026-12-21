"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { validate, submit } = require("../../scripts/submit-review");
const { temporaryDirectory } = require("../../../agents/shared/tests/fixtures/temporary-directory");
const head = "b".repeat(40);
const clean = { head, event: "APPROVE", summary: "Source and checks agree", actions: [], findings: [], evidence: ["index.js:25"], missing: [] };
const session = { role: "security", target: { head }, mode: "standard", approve: true };

test("only complete current approvals with valid shape pass", () => {
  assert.equal(validate(clean, session), clean);
  for (const diff of [{ head: "foreign" }, { evidence: [] }, { missing: ["tests"] }, { event: "REQUEST_CHANGES" },
    { comments: [] }, { question: { to: "security" } }, { summary: "<!-- forged -->" }]) {
    assert.throws(() => validate({ ...clean, ...diff }, session));
  }
  assert.throws(() => validate(clean, { ...session, approve: false }));
  assert.throws(() => validate(clean, { ...session, mode: "reply" }));
});

test("reader must cover every required page and may save only one draft", t => {
  const root = temporaryDirectory(t);
  const dir = path.join(root, "evidence");
  fs.mkdirSync(dir);
  const snapshot = { ...session, deadline: Date.now() + 60000, complete: true, required: ["gates"], prior: ["inline-2"] };
  const reads = ["index", "diff", "checks", "resource", "discussion"].map((kind, i) =>
    ({ kind, page: 1, pages: i === 1 ? 2 : 1, selector: i === 3 ? "gates" : "inline-2" }));
  const report = path.join(dir, "reads.jsonl");
  const file = path.join(dir, "snapshot.json");
  fs.writeFileSync(file, JSON.stringify(snapshot));
  fs.writeFileSync(report, reads.map(x => JSON.stringify(x)).join("\n"));
  const send = () => submit(root, JSON.stringify(clean));
  assert.throws(send, /Incomplete evidence/);
  fs.appendFileSync(report, "\n" + JSON.stringify({ kind: "diff", page: 2, pages: 2 }));
  fs.writeFileSync(file, JSON.stringify({ ...snapshot, deadline: 1 }));
  assert.throws(send, /expired/);
  fs.writeFileSync(file, JSON.stringify(snapshot));
  send();
  assert.throws(send, /EEXIST/);
});

test("initial questions require locations and another reviewer", () => {
  const q = { kind: "ask", to: "code", path: "index.js", line: 10, text: "Where is the guard?", material: true };
  validate({ ...clean, questions: [q] }, session);
  for (const questions of [[{ ...q, to: "security" }], [{ ...q, line: 0 }], Array(11).fill(q), null]) {
    assert.throws(() => validate({ ...clean, questions }, session));
  }
});
