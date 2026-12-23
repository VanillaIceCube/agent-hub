"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { temporaryDirectory } = require("../../../agents/shared/tests/fixtures/temporary-directory");
const YAML = require("yaml");
const { buildAlertRequest, triageUsage } = require("../../../agents/shared/triage/scripts/triage-runner");
const { run } = require("../../actions/group-security-alerts/group-security-alerts");

const prompt = { instructions: "policy", input: "untrusted alerts" };

test("the action defaults to a bounded response with web search off", () => {
  const action = YAML.parse(fs.readFileSync(path.join(__dirname, "../../actions/group-security-alerts/action.yml"), "utf8"));
  const inputs = action.runs.steps.at(-1).env;
  assert.equal(inputs.ALERTS_PATH, "${{ inputs.alerts_path }}");
  assert.equal(inputs.ENABLE_WEB_SEARCH, "${{ inputs.enable_web_search }}");
  const body = buildAlertRequest({ ENABLE_WEB_SEARCH: action.inputs.enable_web_search.default }, prompt);
  assert.equal(body.max_output_tokens, 16000);
  assert.equal(body.tools, undefined);
  assert.equal(body.tool_choice, undefined);
});

test('triage telemetry uses the settings sent to the provider', () => {
  for (const [overrides, effort] of [
    [{}, 'medium'],
    [{ MODEL: '', REASONING_EFFORT: '' }, 'medium'],
    [{ MODEL: 'fixture-model', REASONING_EFFORT: 'low' }, 'low'],
  ]) {
    const inputs = { ...overrides, ENABLE_WEB_SEARCH: 'false' };
    const body = buildAlertRequest(inputs, prompt);
    const usage = triageUsage([{}], 10, inputs);
    assert.equal(body.model, overrides.MODEL || 'gpt-6-luna');
    assert.equal(body.reasoning.effort, effort);
    assert.equal(body.max_output_tokens, 16000);
    assert.equal(usage.model, body.model);
    assert.equal(usage.reasoning_effort, effort);
    assert.equal(usage.max_output_tokens, 16000);
  }
});

const actionDirectory = path.resolve(__dirname, '../../actions/group-security-alerts');
const actionSteps = YAML.parse(fs.readFileSync(path.join(actionDirectory, 'action.yml'), 'utf8')).runs.steps;

test('Alert grouping validates requests and handles unavailable output without a live provider', async t => {
  const step = actionSteps.at(-1);
  assert.equal(step.run.trim(), 'node "$GITHUB_ACTION_PATH/group-security-alerts.js"');
  const dir = temporaryDirectory(t);
  const alertsPath = path.join(dir, 'security-alerts.json');
  fs.writeFileSync(alertsPath, 'quoted "alert"\nsecond line');
  const base = {
    OPENAI_API_KEY: 'synthetic-key', OPENAI_PROJECT_ID: 'synthetic-project',
    GITHUB_REPOSITORY: 'example/app', MODEL: 'gpt-6-luna', ENABLE_WEB_SEARCH: 'true',
    RUNNER_TEMP: dir, ALERTS_PATH: alertsPath, GITHUB_OUTPUT: path.join(dir, 'output'), GITHUB_STEP_SUMMARY: path.join(dir, 'summary'),
  };
  async function invoke(overrides, send) {
    fs.writeFileSync(base.GITHUB_OUTPUT, '');
    fs.writeFileSync(base.GITHUB_STEP_SUMMARY, '');
    await run({ ...base, ...overrides }, send);
    return {
      output: fs.readFileSync(base.GITHUB_OUTPUT, 'utf8'),
      summary: fs.readFileSync(base.GITHUB_STEP_SUMMARY, 'utf8'),
    };
  }
  await assert.rejects(invoke({ ALERTS_PATH: base.GITHUB_OUTPUT }, assert.fail), /Unexpected security alert path/);
  fs.unlinkSync(alertsPath);
  fs.linkSync(base.GITHUB_OUTPUT, alertsPath);
  await assert.rejects(invoke({}, assert.fail), /single-link/);
  fs.unlinkSync(alertsPath);
  if (process.platform === 'linux') {
    fs.symlinkSync(base.GITHUB_OUTPUT, alertsPath);
    await assert.rejects(invoke({}, assert.fail), { code: 'ELOOP' });
    fs.unlinkSync(alertsPath);
  }
  fs.writeFileSync(alertsPath, 'quoted "alert"\nsecond line');
  const success = await invoke({}, async (body, credentials) => {
    assert.deepEqual(credentials, { apiKey: "synthetic-key", projectId: "synthetic-project" });
    assert.match(body.instructions, /^You are RoboCop, the AI Security Officer for example\/app\./);
    assert.match(body.instructions, /Return only valid JSON/);
    assert.doesNotMatch(body.instructions, /quoted/);
    assert.equal(body.input, 'quoted "alert"\nsecond line');
    assert.equal(body.max_output_tokens, 16000);
    assert.deepEqual(body.tools, [{ type: "web_search", search_context_size: "medium" }]);
    assert.equal(body.tool_choice, "required");
    assert.doesNotMatch(JSON.stringify(body), /synthetic-key/);
    return JSON.stringify({ output: [{ type: "message", content: [{ type: "output_text", text: "fixture response" }] }] });
  });
  assert.match(success.output, /fixture response/);
  let contacted = false;
  const missing = await invoke({ OPENAI_API_KEY: '' }, () => { contacted = true; });
  assert.equal(contacted, false);
  assert.match(missing.output, /Missing secret\(s\): OPENAI_API_KEY/);
  assert.match(missing.summary, /unavailable/);
  for (const [send, expected] of [
    [async () => { throw new Error('private transport details'); }, /request failed before a response/],
    [async () => 'not-json', /not valid JSON/],
    [async () => 'null', /did not return a response/],
    [async () => '{"error":{"message":"private provider details","code":"private provider details"}}', /provider rejected the request/],
    [async () => '{"error":{"message":"private provider details","code":"rate_limit_exceeded","type":"tokens"}}', /OpenAI API error: rate_limit_exceeded/],
    [async () => '{"error":{"message":"private provider details","type":"insufficient_quota"}}', /OpenAI API error: insufficient_quota/],
  ]) {
    const result = await invoke({}, send);
    assert.match(result.output, expected);
    assert.match(result.summary, /unavailable/);
    assert.doesNotMatch(result.output + result.summary, /private (transport|provider) details/);
  }
});
