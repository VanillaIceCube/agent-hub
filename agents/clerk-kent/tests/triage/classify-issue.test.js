"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { TriageError } = require("../../../shared/core/scripts/github");
const { feedbackFixture } = require("../fixtures/site");
const { encode, decode } = require("../../triage/scripts/classify-issue");

test("Clerk Kent receives identity and task instructions separately from the report", async () => {
  const { site, issue } = feedbackFixture();
  const title = issue.title;
  await site.run(issue);
  const { body, input } = site.calls[0];
  assert.match(body.instructions, /^You are Clerk Kent/);
  assert.match(body.instructions, /Classify a GitHub issue/);
  assert.equal(body.instructions.includes(title), false);
  assert.equal(input.title, title);
  assert.equal(body.text.format.strict, true);
});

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
  site.services.send = () => { throw new Error("private provider details"); };
  await assert.rejects(site.run(issue), /Could not verify the OpenAI response/);
  site.services.send = () => '{"status":"incomplete"}';
  await assert.rejects(site.run(issue), /Incomplete/);
  assert.equal(site.writes.length, 0);
});

test("new model decisions must include a known owner and valid field and sister selections", async () => {
  const { site, issue, decision } = feedbackFixture();
  for (const invalid of [{ owner: undefined }, { owner: "other" }, { sisters: [2] }, { priority: "P7" }, { summary: "" }]) {
    site.model = () => ({ ...decision, ...invalid });
    await assert.rejects(site.run(issue), TriageError);
  }
  assert.equal(site.writes.length, 0);
});

test("only a completed model message can supply a classification", async () => {
  const { site, issue, decision } = feedbackFixture();
  const content = [{ type: "output_text", text: JSON.stringify(decision) }];
  const tool = { type: "function_call", content };
  site.services.send = () => JSON.stringify({ status: "completed", output: [tool] });
  await assert.rejects(site.run(issue), /Could not verify the OpenAI response/);
  assert.equal(site.writes.length, 0);

  const message = { type: "message", content };
  site.services.send = () => JSON.stringify({ status: "completed", output: [tool, message] });
  await site.run(issue);
  assert.equal(issue.title, decision.title);
});
