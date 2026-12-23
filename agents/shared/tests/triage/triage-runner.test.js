"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { triageUsage } = require("../../triage/scripts/triage-runner");

const request = { model: "gpt-6-luna", reasoning: { effort: "medium" }, max_output_tokens: 4096 };

test("usage distinguishes a token estimate from the unknown bill", () => {
  const response = {
    model: request.model, service_tier: "default",
    usage: {
      input_tokens: 1000, output_tokens: 200,
      input_tokens_details: { cached_tokens: 100 }, output_tokens_details: { reasoning_tokens: 50 },
    },
  };
  const usage = triageUsage([response], 2345, request);
  assert.equal(usage.estimated_known_token_cost_usd, 0.000191);
  assert.equal(usage.session_duration_ms, 2345);
  assert.equal(usage.total_billed_cost_usd, null);
  assert.equal(usage.max_output_tokens, request.max_output_tokens);
  assert.equal(usage.reasoning_effort, request.reasoning.effort);
});

test("missing measurements and long contexts leave pricing unknown", () => {
  for (const response of [null, {}, [], 1, true, "private response"]) {
    const usage = triageUsage([response], 1, request);
    assert.equal(usage.input_tokens, null);
    assert.equal(usage.estimated_known_token_cost_usd, null);
    assert.doesNotMatch(JSON.stringify(usage), /private response/);
  }
  const incomplete = { usage: { input_tokens: 1, output_tokens: 1 } };
  const long = {
    model: request.model, service_tier: "default",
    usage: { input_tokens: 272001, output_tokens: 1, input_tokens_details: { cached_tokens: 0 } },
  };
  assert.equal(triageUsage([incomplete], 1, request).estimated_known_token_cost_usd, null);
  assert.equal(triageUsage([long], 1, request).estimated_known_token_cost_usd, null);
});

test("each request must qualify for pricing before reporting a total", () => {
  const response = { model: request.model, service_tier: "default",
    usage: { input_tokens: 150000, output_tokens: 10, input_tokens_details: { cached_tokens: 0 } } };
  const override = { ...request, model: "fixture-model" };
  assert.equal(triageUsage([{ ...response, model: override.model }], 100, override).estimated_known_token_cost_usd, null);
  const both = triageUsage([response, response], 100, request);
  assert.equal(both.input_tokens, 300000);
  assert.equal(both.estimated_known_token_cost_usd, 0.03001);
  for (const other of [undefined, { ...response, service_tier: "unknown" }]) {
    const partial = triageUsage([response, other], 100, request);
    assert.equal(partial.estimated_known_token_cost_usd, null);
    assert.equal(partial.input_tokens, other ? 300000 : null);
  }
});
