"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { messageTexts } = require("../../core/scripts/openai");

test("only text from model messages is returned, in response order", () => {
  const text = value => ({ type: "output_text", text: value });
  assert.deepEqual(messageTexts([
    { type: "function_call", content: [text("ignore")] },
    { type: "message", content: [text("first"), { type: "refusal" }, text(123)] },
    { type: "message", content: [text("second")] },
  ]), ["first", "second"]);
});
