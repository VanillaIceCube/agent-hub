"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { proposal, applyDiscussion, readProposal, validateAnswers } = require("../../review/scripts/consultation");

const finding = { id: "code-1", path: "a file.js", line: 5, severity: "high", body: "Guard missing\n\n> Details",
  evidence: "Visible at line 5", action: "Check permissions" };
const offered = { event: "REQUEST_CHANGES", finding };
const slot = { key: "question", role: "code", kind: "ask", target: "security", material: 1, transfer: 1 };
const original = { body: "defer → RoboCop · sha\n\n" + proposal(offered) + "\n\nIs access checked?", html_url: "ask" };
const result = { role: "security" };
const message = { body: "concern · [Question](ask) · sha · accepted code-1\n\nAgreed.", html_url: "answer" };
const exchange = { slot, original, result, message };
const pending = () => new Map([["question", { kind: "defer", findingId: finding.id, material: true }]]);
const draft = findings => ({ findings, evidence: [], missing: [], event: findings.length ? "REQUEST_CHANGES" : "APPROVE" });

test("the specialist must explicitly accept the exact offered finding", () => {
  assert.deepEqual(readProposal(slot, original), offered);
  const evidence = { role: "security", questions: [{ body: original.body, offer: offered }], turn: 1 };
  const answer = { text: "Agreed.", decision: "concern", accept: "code-1" };
  validateAnswers(evidence, [answer]);
  for (const change of [{ decision: "unknown" }, { accept: "code-2" }, { followup: {} }]) {
    assert.throws(() => validateAnswers(evidence, [{ ...answer, ...change }]));
  }
  assert.throws(() => validateAnswers({ ...evidence, questions: [{ body: original.body, offer: null }] }, [answer]));
  assert.throws(() => readProposal(slot, { body: "missing" }));
});

test("same-line findings survive transfer and the specialist formally owns the accepted objection", () => {
  const second = { ...finding, id: "code-2", body: "Different issue" };
  const author = draft([finding, second]);
  applyDiscussion(author, "code", [exchange], pending());
  assert.deepEqual(author.findings, [second]);
  assert.equal(author.event, "REQUEST_CHANGES");
  const specialist = draft([]);
  applyDiscussion(specialist, "security", [exchange], new Map());
  assert.deepEqual(specialist.findings, [finding]);
  assert.equal(specialist.event, "REQUEST_CHANGES");
  const single = draft([finding]);
  applyDiscussion(single, "code", [exchange], pending());
  assert.equal(single.event, "COMMENT");
  assert.deepEqual(single.findings, []);
  assert.match(single.summary, /security reviewer .*accepted code-1/);
});

test("an opinion, timeout or conflicting finding cannot silently transfer ownership", () => {
  for (const reply of [undefined, { body: "concern · [Question](ask) · sha\n\nNeeds work.", html_url: "answer" }]) {
    const author = draft([finding]);
    applyDiscussion(author, "code", [{ ...exchange, message: reply }], pending());
    assert.deepEqual(author.findings, [finding]);
    if (!reply) assert.equal(author.missing.length, 1);
  }
  assert.throws(() => applyDiscussion(draft([{ ...finding, body: "Another issue" }]), "code", [exchange], pending()));
  assert.throws(() => applyDiscussion(draft([finding]), "code", [exchange, exchange], pending()));
});

test("an accepted forwarded finding has exactly one owner", () => {
  const forwarded = { ...exchange, slot: { ...slot, parent: slot.key, key: "next", role: "security", target: "build" },
    result: { role: "build" } };
  const first = { ...exchange, message: { body: "unknown · [Question](ask) · sha\n\nChecking build.", html_url: "first" } };
  const drafts = [draft([finding]), draft([]), draft([])];
  ["code", "security", "build"].forEach((role, i) => {
    applyDiscussion(drafts[i], role, [first, forwarded], i === 0 ? pending() : new Map());
  });
  assert.deepEqual(drafts.map(item => item.findings.length), [0, 0, 1]);
  assert.equal(drafts[2].event, "REQUEST_CHANGES");
});

test("a forwarding reviewer must have received the original offer", () => {
  const forged = { ...exchange, slot: { ...slot, key: "other", role: "build", parent: "absent" } };
  assert.throws(() => applyDiscussion(draft([]), "security", [forged], new Map()), /forwarded/);
  assert.throws(() => applyDiscussion(draft([finding]), "code", [exchange], new Map()), /original proposal/);
  assert.throws(() => applyDiscussion(draft([]), "security",
    [{ ...exchange, slot: { ...slot, role: "build" } }], new Map()), /original proposal/);
});

test("accepting a nonblocking observation replaces the clean summary without escalating it", () => {
  const specialist = { ...draft([]), summary: "Ready to merge" };
  const comment = { ...original, body: original.body.replace("REQUEST_CHANGES", "COMMENT") };
  applyDiscussion(specialist, "security", [{ ...exchange, original: comment }], new Map());
  assert.equal(specialist.event, "COMMENT");
  assert.equal(specialist.summary, "Agreed.");
  assert.deepEqual(specialist.findings, [finding]);
});
