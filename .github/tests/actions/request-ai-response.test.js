"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { temporaryDirectory } = require("../../../agents/shared/tests/fixtures/temporary-directory");
const YAML = require("yaml");
const { payload, metrics } = require("../../../agents/shared/review/scripts/request");
const { run } = require("../../actions/request-ai-response/request-ai-response");
const { taskFor } = require("../../scripts/reviewers");

const prompt = { instructions: "policy", input: "untrusted diff" };

test("the action defaults to a bounded response with web search off", () => {
  const action = YAML.parse(fs.readFileSync(path.join(__dirname, "../../actions/request-ai-response/action.yml"), "utf8"));
  const inputs = action.runs.steps[0].env;
  assert.equal(inputs.MAX_OUTPUT_TOKENS, "${{ inputs.max_output_tokens }}");
  assert.equal(inputs.ENABLE_WEB_SEARCH, "${{ inputs.enable_web_search }}");
  const body = payload({ ENABLE_WEB_SEARCH: action.inputs.enable_web_search.default }, prompt);
  assert.equal(body.max_output_tokens, 16000);
  assert.equal(body.tools, undefined);
  assert.equal(body.tool_choice, undefined);
});

test('reviewers pass overrides through and telemetry uses the settings sent to the provider', () => {
  const variables = { model: 'MODEL', reasoning_effort: 'REASONING_EFFORT', max_output_tokens: 'MAX_OUTPUT_TOKENS' };
  for (const reviewer of ['review-code', 'review-build', 'review-security']) {
    const workflow = YAML.parse(fs.readFileSync(path.join(__dirname, '../../workflows/', reviewer + '.yml'), 'utf8'));
    const request = Object.values(workflow.jobs).flatMap(job => job.steps ?? []).find(step => step.uses === './.github/actions/request-ai-response');
    for (const [input, variable] of Object.entries(variables)) {
      assert.equal(request.with[input], '${{ vars.AI_REVIEW_' + variable + ' }}');
    }
  }
  for (const [overrides, effort, budget] of [
    [{}, 'medium', 16000],
    [{ MODEL: '', REASONING_EFFORT: '', MAX_OUTPUT_TOKENS: '' }, 'medium', 16000],
    [{ REASONING_EFFORT: 'low', MAX_OUTPUT_TOKENS: '2400' }, 'low', 2400],
  ]) {
    const inputs = { ...overrides, ENABLE_WEB_SEARCH: 'false' };
    const body = payload(inputs, prompt);
    const usage = metrics({}, 10, inputs);
    assert.equal(body.model, 'gpt-6-luna');
    assert.equal(body.reasoning.effort, effort);
    assert.equal(body.max_output_tokens, budget);
    assert.equal(usage.model, body.model);
    assert.equal(usage.reasoning_effort, effort);
    assert.equal(usage.max_output_tokens, budget);
  }
});

const actionDirectory = path.resolve(__dirname, '../../actions/request-ai-response');
const actionSteps = YAML.parse(fs.readFileSync(path.join(actionDirectory, 'action.yml'), 'utf8')).runs.steps;

test('Responses action validates requests and handles unavailable output without a live provider', async t => {
  const step = actionSteps[0];
  assert.equal(step.run.trim(), 'node "$GITHUB_ACTION_PATH/request-ai-response.js"');
  const dir = temporaryDirectory(t);
  const diff = path.join(dir, 'code-review-context.txt');
  fs.writeFileSync(diff, 'quoted "change"\nsecond line');
  const base = {
    OPENAI_API_KEY: 'synthetic-key', OPENAI_PROJECT_ID: 'synthetic-project',
    GITHUB_REPOSITORY: 'example/app', MODEL: 'gpt-6-luna', MAX_OUTPUT_TOKENS: '100', ENABLE_WEB_SEARCH: 'true',
    RUNNER_TEMP: dir, DIFF_PATH: diff, GITHUB_OUTPUT: path.join(dir, 'output'), GITHUB_STEP_SUMMARY: path.join(dir, 'summary'),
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
  await assert.rejects(invoke({ DIFF_PATH: base.GITHUB_OUTPUT }, assert.fail), /Unexpected reviewer context path/);
  const linked = path.join(dir, 'build-review-context.txt');
  fs.linkSync(base.GITHUB_OUTPUT, linked);
  await assert.rejects(invoke({ DIFF_PATH: linked }, assert.fail), /single-link/);
  if (process.platform === 'linux') {
    const symlink = path.join(dir, 'security-review-context.txt');
    fs.symlinkSync(base.GITHUB_OUTPUT, symlink);
    await assert.rejects(invoke({ DIFF_PATH: symlink }, assert.fail), { code: 'ELOOP' });
  }
  let request;
  const https = require('node:https');
  const { Readable, Writable } = require('node:stream');
  t.mock.method(https, 'request', (url, options, respond) => {
    request = { url, options };
    return new Writable({
      write(chunk, _encoding, callback) { request.body = JSON.parse(chunk); callback(); },
      final(callback) {
        const response = { output: [{ type: 'message', content: [{ type: 'output_text', text: 'fixture response' }] }] };
        respond(Readable.from([Buffer.from(JSON.stringify(response))]));
        callback();
      },
    });
  });
  const success = await invoke({});
  assert.equal(request.url, 'https://api.openai.com/v1/responses');
  assert.equal(request.options.method, 'POST');
  assert.equal(request.options.headers.Authorization, 'Bearer synthetic-key');
  assert.equal(request.options.headers['OpenAI-Project'], 'synthetic-project');
  const body = request.body;
  assert.ok(body.input.startsWith("Review this pull request as Obi-Wan Code-nobi, the AI Code Reviewer for example/app"));
  assert.ok(body.input.endsWith('context follows:\nquoted "change"\nsecond line'));
  assert.match(body.instructions, /^You are Obi-Wan Code-nobi, the AI Code Reviewer for example\/app/);
  assert.equal(body.max_output_tokens, 100);
  assert.deepEqual(body.tools, [{ type: 'web_search', search_context_size: 'medium' }]);
  assert.equal(body.tool_choice, 'required');
  assert.doesNotMatch(JSON.stringify(body), /synthetic-key/);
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
    assert.match(result.summary, /"input_tokens": null/);
    assert.doesNotMatch(result.output + result.summary, /private (transport|provider) details/);
  }
});

for (const [review, agent] of [["build", "lint-eastwood"], ["code", "obi-wan"], ["security", "robo-cop"]]) {
  test(`${review} workflow pairs its evidence with the correct agent's trusted prompts`, async t => {
    const root = path.resolve(__dirname, "../../..");
    const dir = temporaryDirectory(t);
    const workflow = YAML.parse(fs.readFileSync(path.join(root, ".github/workflows", `review-${review}.yml`), "utf8"));
    const steps = workflow.jobs.review.steps;
    const context = steps.find(step => step.uses === "./.github/actions/write-review-context");
    const request = steps.find(step => step.id === "openai");
    const task = `agents/${agent}/review`;
    assert.equal(request.with.diff_path, context.with.context_path);
    const { reviewer } = taskFor(path.basename(request.with.diff_path));
    for (const step of steps.filter(step => step.with?.persona_name)) {
      assert.equal(step.with.persona_name, reviewer.name);
    }
    const diff = path.join(dir, path.basename(request.with.diff_path));
    const untrusted = "Evidence {repository} {thread_rules} {gateway_rules} must remain literal.";
    fs.writeFileSync(diff, untrusted);
    let captured;
    await run({
      GITHUB_REPOSITORY: "example/project", RUNNER_TEMP: dir, DIFF_PATH: diff, GITHUB_OUTPUT: path.join(dir, "output"),
      OPENAI_API_KEY: "test", OPENAI_PROJECT_ID: "test", ENABLE_WEB_SEARCH: "false",
    }, async body => {
      captured = body;
      return '{"output":[{"type":"message","content":[{"type":"output_text","text":"ok"}]}]}';
    });
    const prompt = name => fs.readFileSync(path.join(root, task, "prompts", name), "utf8").replaceAll("{repository}", "example/project");
    const rules = name => fs.readFileSync(path.join(root, "agents/shared/review/prompts", name), "utf8").trimEnd();
    const expected = prompt("prompt.md")
      .replace("{thread_rules}", rules("thread-rules.md"))
      .replace("{gateway_rules}", rules("gateway-rules.md"));
    assert.equal(captured.instructions, prompt("system.md").trimEnd());
    assert.equal(captured.input, expected + untrusted);
    assert.equal(expected.split("Revalidate every prior finding").length - 1, 1);
    assert.equal(expected.includes("For gateway changes"), review !== "build");
  });
}
