"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { TriageError } = require("../../../shared/core/scripts/github");
const { feedbackFixture } = require("../fixtures/site");
const { encode, decode } = require("../../triage/scripts/classify-issue");

test("a saved decision must preserve valid references for replay", () => {
  const { decision } = feedbackFixture();
  const saved = { plan: decision, originalTitle: "Title", bodyHash: "a".repeat(64), parent: null, sisters: [] };
  assert.deepEqual(decode(encode(saved)), saved);
  assert.throws(() => decode(encode({ ...saved, sisters: [["example/app", -2]] })), /Invalid saved issue plan/);
});

test("invalid selections, timeouts and incomplete responses leave issues untouched", async () => {
  const { site, issue, decision } = feedbackFixture();
  decision.parent = 2;
  await assert.rejects(site.run(issue), TriageError);
  site.services.decide = () => { throw new TriageError("Unavailable decision"); };
  await assert.rejects(site.run(issue), /Unavailable decision/);
  assert.equal(site.writes.length, 0);
});

test("new model decisions must include a known owner and valid field and sister selections", async () => {
  const { site, issue, decision } = feedbackFixture();
  for (const invalid of [{ owner: undefined }, { owner: "other" }, { sisters: [2] }, { priority: "P7" }, { summary: "" },
    { summary: "<!-- hidden -->" }, { verification: "ghp_abcdefgh" }, { extra: "unknown field" }]) {
    site.model = () => ({ ...decision, ...invalid });
    await assert.rejects(site.run(issue), TriageError);
  }
  assert.equal(site.writes.length, 0);
});
