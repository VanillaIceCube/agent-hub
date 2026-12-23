"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { temporaryDirectory } = require("../../../agents/shared/tests/fixtures/temporary-directory");
const YAML = require("yaml");
const { buildAlertRequest } = require("../../../agents/robo-cop/triage/scripts/alert-groups");
const { runTriage } = require("../../../agents/shared/triage/scripts/triage-runner");
const { simulateOpenCode, response, message, call } = require("../../../agents/shared/tests/fixtures/responses");
const { run } = require("../../actions/group-security-alerts/group-security-alerts");

const repository = "VanillaIceCube/notoli";

test("the action defaults to a bounded response with web search off", () => {
  const action = YAML.parse(fs.readFileSync(path.join(__dirname, "../../actions/group-security-alerts/action.yml"), "utf8"));
  const inputs = action.runs.steps.at(-1).env;
  assert.equal(inputs.ALERTS_PATH, "${{ inputs.alerts_path }}");
  assert.equal(inputs.ENABLE_WEB_SEARCH, "${{ inputs.enable_web_search }}");
  const body = buildAlertRequest({ GITHUB_REPOSITORY: repository, ENABLE_WEB_SEARCH: action.inputs.enable_web_search.default }, "alerts");
  assert.equal(body.max_output_tokens, 16000);
  assert.equal(body.tools, undefined);
  assert.equal(body.tool_choice, undefined);
});

test("RoboCop uses the caller snapshot, reports both turns and outputs only the draft", async t => {
  const dir = temporaryDirectory(t);
  const env = {
    RUNNER_TEMP: dir, ALERTS_PATH: path.join(dir, "security-alerts.json"),
    GITHUB_OUTPUT: path.join(dir, "output"), GITHUB_STEP_SUMMARY: path.join(dir, "summary"),
    GITHUB_REPOSITORY: repository, READ_TOKEN: "private-read-token", ENABLE_WEB_SEARCH: "false",
    OPENAI_API_KEY: "fixture-key", OPENAI_PROJECT_ID: "caller-project",
  };
  fs.writeFileSync(env.ALERTS_PATH, "untrusted alerts");
  t.mock.method(global, "fetch", async () => Response.json([{ type: "required_status_checks" }]));
  let turns = 0;
  await run(env, (body, credentials, inputs) => runTriage(body, credentials, inputs, {
    run: (options, handle) => {
      assert.equal(options.role, "robo-cop");
      assert.equal(options.directory, path.join(dir, "opencode"));
      assert.doesNotMatch(JSON.stringify(options), /fixture-key|private-read-token/);
      return simulateOpenCode(options, handle);
    },
    fetch: async (_, options) => {
      const request = JSON.parse(options.body);
      assert.equal(new Headers(options.headers).get("openai-project"), env.OPENAI_PROJECT_ID);
      assert.equal(request.max_output_tokens, 16000);
      assert.equal(request.reasoning.effort, "medium");
      assert.equal(request.model, "gpt-6-luna");
      assert.doesNotMatch(options.body, /private-read-token|fixture-key/);
      if (++turns === 1) return response(call("read_repository_evidence", { topic: "rules" }));
      assert.match(request.input.at(-1).output, /required_status_checks/);
      return response(message('{"groups":[]}'));
    },
  }));
  assert.match(fs.readFileSync(env.GITHUB_OUTPUT, "utf8"), /\n\{"groups":\[\]\}\n/);
  const usage = fs.readFileSync(env.GITHUB_STEP_SUMMARY, "utf8");
  assert.match(usage, /"input_tokens": 202/);
  assert.match(usage, /"output_tokens": 30/);
  assert.match(usage, /"requests": 2/);
  assert.match(usage, /"max_output_tokens": 16000/);
  assert.doesNotMatch(usage, /private-read-token|fixture-key|untrusted alerts/);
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
    return fs.readFileSync(base.GITHUB_OUTPUT, "utf8");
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
    assert.deepEqual(credentials, { role: "robo-cop", apiKey: "synthetic-key", projectId: "synthetic-project" });
    assert.match(body.instructions, /^You are RoboCop, the AI Security Officer for example\/app\./);
    assert.match(body.instructions, /Return only valid JSON/);
    assert.doesNotMatch(body.instructions, /quoted/);
    assert.equal(body.input, 'quoted "alert"\nsecond line');
    assert.equal(body.max_output_tokens, 16000);
    assert.deepEqual(body.tools, [{ type: "web_search", search_context_size: "medium" }]);
    assert.equal(body.tool_choice, "required");
    assert.doesNotMatch(JSON.stringify(body), /synthetic-key/);
    return { status: "completed", output: [message('{"groups":[]}')] };
  });
  assert.match(success, /"groups"/);
  await assert.rejects(invoke({ OPENAI_API_KEY: "" }, assert.fail), /Missing secret\(s\): OPENAI_API_KEY/);
  for (const [send, expected] of [
    [async () => { throw new Error("OpenCode container failed"); }, "OpenCode container failed"],
    [async () => { throw new Error("private details"); }, "Triage session failed. Check OpenCode and provider access."],
    [async () => { throw Object.assign(new Error("private details"), { code: "rate_limit_exceeded" }); }, "OpenAI API error: rate_limit_exceeded."],
    [async () => { throw Object.assign(new Error("private details"), { type: "insufficient_quota" }); }, "OpenAI API error: insufficient_quota."],
    [async () => ({ status: "completed", output: [message("private draft")] }), "RoboCop returned invalid alert group JSON. No issues changed."],
    [async () => ({ status: "incomplete" }), "Incomplete alert grouping response."],
    [async () => ({ status: "completed", output: [] }), "RoboCop returned no alert draft."],
  ]) {
    await assert.rejects(invoke({}, send), { message: expected });
    assert.equal(fs.readFileSync(base.GITHUB_OUTPUT, "utf8"), "");
    assert.doesNotMatch(fs.readFileSync(base.GITHUB_STEP_SUMMARY, "utf8"), /private details/);
  }
});
