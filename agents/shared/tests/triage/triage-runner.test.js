"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const { temporaryDirectory } = require("../fixtures/temporary-directory");
const { simulateOpenCode, response, message, call } = require("../fixtures/responses");
const { buildAlertRequest, triageUsage, runTriage } = require("../../triage/scripts/triage-runner");

const prompt = { instructions: "policy", input: "untrusted alerts" };
const env = { MODEL: 'gpt-6-luna', ENABLE_WEB_SEARCH: 'false' };

test('model and effort overrides validate without changing output limits', () => {
  assert.equal(buildAlertRequest(env, prompt).reasoning.effort, 'medium');
  for (const effort of ['none', 'low', 'medium', 'high', 'xhigh', 'max']) assert.equal(buildAlertRequest({ ...env, REASONING_EFFORT: effort }, prompt).reasoning.effort, effort);
  const other = { ...env, MODEL: "fixture-model" };
  assert.equal(buildAlertRequest(other, prompt).model, other.MODEL);
  assert.equal(buildAlertRequest(other, prompt).max_output_tokens, 16000);
  for (const override of [{ MODEL: 'bad model' }, { REASONING_EFFORT: 'ultra' }, { ENABLE_WEB_SEARCH: 'yes' }]) {
    assert.throws(() => buildAlertRequest({ ...env, ...override }, prompt));
  }
});

test('telemetry distinguishes measured tokens/latency, dated estimate and unknown billed total', () => {
  const r = triageUsage([{ model: 'gpt-6-luna', service_tier: 'default', usage: { input_tokens: 1000, output_tokens: 200, input_tokens_details: { cached_tokens: 100 }, output_tokens_details: { reasoning_tokens: 50 } } }], 2345, env);
  assert.equal(r.estimated_known_token_cost_usd, 0.000191);
  assert.equal(r.session_duration_ms, 2345); assert.equal(r.total_billed_cost_usd, null);
  assert.equal(triageUsage([{}], 20, env).input_tokens, null);
  assert.equal(triageUsage([{}], 20, env).estimated_known_token_cost_usd, null);
  assert.equal(triageUsage([{ usage: { input_tokens: 1, output_tokens: 1 } }], 1, env).estimated_known_token_cost_usd, null);
  assert.doesNotMatch(JSON.stringify(r), /untrusted alerts|sk-/);
});

test('valid non-object JSON and long-context usage remain unknown rather than throwing or underpricing', () => {
  for (const response of [null, [], 1, true, 'private response']) {
    const result = triageUsage([response], 1, env);
    assert.equal(result.input_tokens, null); assert.equal(result.estimated_known_token_cost_usd, null);
  }
  assert.equal(triageUsage([{ model: 'gpt-6-luna', service_tier: 'default', usage: { input_tokens: 272001, output_tokens: 1, input_tokens_details: { cached_tokens: 0 } } }], 1, env).estimated_known_token_cost_usd, null);
});

test("each request must qualify for pricing before reporting a total", () => {
  const response = { model: env.MODEL, service_tier: "default",
    usage: { input_tokens: 150000, output_tokens: 10, input_tokens_details: { cached_tokens: 0 } } };
  const other = { ...env, MODEL: "fixture-model" };
  assert.equal(triageUsage([{ ...response, model: other.MODEL }], 100, other).estimated_known_token_cost_usd, null);
  const both = triageUsage([response, response], 100, env);
  assert.equal(both.input_tokens, 300000);
  assert.equal(both.estimated_known_token_cost_usd, 0.03001);
  for (const other of [undefined, { ...response, service_tier: "unknown" }]) {
    const partial = triageUsage([response, other], 100, env);
    assert.equal(partial.estimated_known_token_cost_usd, null);
    assert.equal(partial.input_tokens, other ? 300000 : null);
  }
});

test("both tasks use the caller snapshot, project and read tool, summing every model turn", async t => {
  const dir = temporaryDirectory(t);
  const creds = { apiKey: "fixture-key", projectId: "caller-project" };
  t.mock.method(global, "fetch", async () => Response.json([{ type: "required_status_checks" }]));
  for (const role of ["clerk-kent", "robo-cop"]) {
    const summary = path.join(dir, role);
    const inputs = {
      OPERATION: role === "clerk-kent" ? "triage" : undefined, RUNNER_TEMP: dir,
      GITHUB_REPOSITORY: "VanillaIceCube/notoli", READ_TOKEN: "private-read-token", GITHUB_STEP_SUMMARY: summary,
    };
    const limit = role === "clerk-kent" ? 4096 : 16000;
    let requests = 0;
    const raw = await runTriage({ ...buildAlertRequest(env, prompt), max_output_tokens: limit }, creds, inputs, {
      run: (options, handle) => {
        assert.equal(options.role, role);
        assert.equal(options.directory, path.join(dir, "opencode"));
        assert.doesNotMatch(JSON.stringify(options), /fixture-key|private-read-token/);
        return simulateOpenCode(options, handle);
      },
      fetch: async (_, options) => {
        const body = JSON.parse(options.body);
        assert.equal(new Headers(options.headers).get("openai-project"), creds.projectId);
        assert.equal(body.max_output_tokens, limit);
        assert.doesNotMatch(options.body, /private-read-token|fixture-key/);
        if (++requests === 1) return response(call("read_repository_evidence", { topic: "rules" }));
        assert.match(body.input.at(-1).output, /required_status_checks/);
        return response(message("{}"));
      },
    });
    assert.equal(JSON.parse(raw).status, "completed");
    const usage = fs.readFileSync(summary, "utf8");
    assert.match(usage, /"input_tokens": 202/);
    assert.match(usage, /"output_tokens": 30/);
    assert.match(usage, /"requests": 2/);
    assert.doesNotMatch(usage, /private-read-token|fixture-key|untrusted alerts/);
  }
});
