"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { validateDraft } = require("../../review/scripts/draft");

test("a deferral binds one existing finding at its actual location to one reviewer", () => {
  const issue = { path: "a.js", line: 1, severity: "medium", body: "Guard missing", evidence: "No check", action: "Check" };
  const q = { kind: "defer", findingId: "code-1", to: "security", material: true, text: "Is access allowed?", path: "a.js", line: 1 };
  const validate = (questions, id) => validateDraft({
    event: "REQUEST_CHANGES", head: "head", summary: "Guard needed", actions: [], evidence: ["a.js"], missing: [],
    findings: [{ ...issue, id }, { ...issue, body: "Second concern" }], questions,
  }, { name: "Code" }, { role: "code", head: "head" });
  assert.deepEqual(validate([q]).findings.map(f => f.id), ["code-1", "code-2"]);
  for (const changes of [{ findingId: undefined }, { findingId: "security-1" }, { line: 2 }, { kind: "ask" }]) {
    assert.throws(() => validate([{ ...q, ...changes }]), /transfer/);
  }
  assert.throws(() => validate([q], "code-2"), /finding ID/);
  assert.throws(() => validate([q, { ...q, to: "build" }]), /transfer/);
});
