"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { messageTexts, respondWithEvidence } = require("../../core/scripts/openai");

test("only text from model messages is returned, in response order", () => {
  const text = value => ({ type: "output_text", text: value });
  assert.deepEqual(messageTexts([
    { type: "function_call", content: [text("ignore")] },
    { type: "message", content: [text("first"), { type: "refusal" }, text(123)] },
    { type: "message", content: [text("second")] },
  ]), ["first", "second"]);
});

test("triage can request a fixed read once without disclosing its GitHub token", async t => {
  const env = { GITHUB_REPOSITORY: "VanillaIceCube/notoli", READ_TOKEN: "repo-credential" };
  const calls = [];
  t.mock.method(global, "fetch", async (url, init) => {
    assert.equal(url, "https://api.github.com/repos/VanillaIceCube/notoli/rules/branches/main");
    assert.equal(init.method, "GET");
    return Response.json([{ type: "required_status_checks" }]);
  });
  const send = async body => {
    calls.push(body);
    if (calls.length === 1) return JSON.stringify({ output: [{ type: "function_call", name: "read_repository_evidence",
      arguments: '{"topic":"rules"}', call_id: "fixture" }] });
    return "final";
  };
  const output = await respondWithEvidence(send, { input: "issue", instructions: "classify" }, {}, env);
  assert.equal(output, "final");
  assert.equal(calls[0].tools[0].name, "read_repository_evidence");
  assert.equal(calls[1].tools, undefined);
  assert.match(calls[1].input.at(-1).output, /required_status_checks/);
  assert.doesNotMatch(JSON.stringify(calls), /repo-credential/);
});
