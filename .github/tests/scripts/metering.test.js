"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { gateway } = require("../../scripts/metering");

test("reviewer secrets cannot fall back to an upstream key or arbitrary host", async () => {
  await assert.rejects(gateway({ REVIEW_KEY: "sk-" + "x".repeat(35) }, "begin"), /credential/);
  for (const host of ["api.openai.com", "localhost", "example.org/path", ""]) {
    await assert.rejects(gateway({ REVIEW_KEY: "x".repeat(40), REVIEW_GATEWAY_HOST: host }, "begin"), /gateway/);
  }
});
