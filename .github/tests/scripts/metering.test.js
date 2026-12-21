"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { gateway, finish } = require("../../scripts/metering");

test("reviewer secrets cannot fall back to an upstream key or arbitrary host", async () => {
  await assert.rejects(gateway({ REVIEW_KEY: "sk-" + "x".repeat(35) }, "begin"), /credential/);
  for (const host of ["api.openai.com", "localhost", "example.org/path", ""]) {
    await assert.rejects(gateway({ REVIEW_KEY: "x".repeat(40), REVIEW_GATEWAY_HOST: host }, "begin"), /gateway/);
  }
});

test("review and triage require a bounded call count and a positive reservation before publication", async t => {
  const env = { REVIEW_KEY: "t".repeat(40), REVIEW_GATEWAY_HOST: "gateway.example.org" };
  let usage;
  t.mock.method(globalThis, "fetch", async () => Response.json(usage));
  for (usage of [{ calls: 1 }, { calls: 0 }, { calls: 13, reservedMicroUSD: 100 }, { calls: 1, reservedMicroUSD: -1 }]) {
    await assert.rejects(finish(env), /accounting/);
  }
});
