"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { payload, metrics } = require("../../triage/scripts/request");

const prompt = { instructions: "policy", input: "untrusted alerts" };
const env = { MODEL: 'gpt-6-luna', ENABLE_WEB_SEARCH: 'false' };

test('model and effort overrides validate without changing output limits', () => {
  assert.equal(payload(env, prompt).reasoning.effort, 'medium');
  for (const effort of ['none', 'low', 'medium', 'high', 'xhigh', 'max']) assert.equal(payload({ ...env, REASONING_EFFORT: effort }, prompt).reasoning.effort, effort);
  const other = { ...env, MODEL: "fixture-model" };
  assert.equal(payload(other, prompt).model, other.MODEL);
  assert.equal(payload(other, prompt).max_output_tokens, 16000);
  for (const override of [{ MODEL: 'bad model' }, { REASONING_EFFORT: 'ultra' }, { ENABLE_WEB_SEARCH: 'yes' }]) {
    assert.throws(() => payload({ ...env, ...override }, prompt));
  }
});

test('telemetry distinguishes measured tokens/latency, dated estimate and unknown billed total', () => {
  const r = metrics([{ model: 'gpt-6-luna', service_tier: 'default', usage: { input_tokens: 1000, output_tokens: 200, input_tokens_details: { cached_tokens: 100 }, output_tokens_details: { reasoning_tokens: 50 } } }], 2345, env);
  assert.equal(r.estimated_known_token_cost_usd, 0.000191);
  assert.equal(r.request_latency_ms, 2345); assert.equal(r.total_billed_cost_usd, null);
  assert.equal(metrics([{}], 20, env).input_tokens, null);
  assert.equal(metrics([{}], 20, env).estimated_known_token_cost_usd, null);
  assert.equal(metrics([{ usage: { input_tokens: 1, output_tokens: 1 } }], 1, env).estimated_known_token_cost_usd, null);
  assert.doesNotMatch(JSON.stringify(r), /untrusted alerts|sk-/);
});

test('valid non-object JSON and long-context usage remain unknown rather than throwing or underpricing', () => {
  for (const response of [null, [], 1, true, 'private response']) {
    const result = metrics([response], 1, env);
    assert.equal(result.input_tokens, null); assert.equal(result.estimated_known_token_cost_usd, null);
  }
  assert.equal(metrics([{ model: 'gpt-6-luna', service_tier: 'default', usage: { input_tokens: 272001, output_tokens: 1, input_tokens_details: { cached_tokens: 0 } } }], 1, env).estimated_known_token_cost_usd, null);
});

test("each request must qualify for pricing before reporting a total", () => {
  const response = { model: env.MODEL, service_tier: "default",
    usage: { input_tokens: 150000, output_tokens: 10, input_tokens_details: { cached_tokens: 0 } } };
  const other = { ...env, MODEL: "fixture-model" };
  assert.equal(metrics([{ ...response, model: other.MODEL }], 100, other).estimated_known_token_cost_usd, null);
  const both = metrics([response, response], 100, env);
  assert.equal(both.input_tokens, 300000);
  assert.equal(both.estimated_known_token_cost_usd, 0.03001);
  for (const other of [undefined, { ...response, service_tier: "unknown" }]) {
    const partial = metrics([response, other], 100, env);
    assert.equal(partial.estimated_known_token_cost_usd, null);
    assert.equal(partial.input_tokens, other ? 300000 : null);
  }
});
