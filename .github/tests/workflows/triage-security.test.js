"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const YAML = require("yaml");

const root = path.resolve(__dirname, '../../..');

const load = name => YAML.parse(fs.readFileSync(path.resolve(root, name), 'utf8'));

const manifest = load('.github/actions/track-security-alerts/action.yml');

const draftStep = manifest.runs.steps.find(step => step.id === "openai");

test("repository variables resolve in the ticket workflow and validated settings reach the model", () => {
  for (const dir of fs.readdirSync(path.join(root, ".github/actions"))) {
    const file = path.join(root, ".github/actions", dir, "action.yml");
    if (fs.existsSync(file) && load(file).runs.using === "composite") {
      assert.doesNotMatch(fs.readFileSync(file, "utf8"), /\$\{\{[^}]*\bvars(?:\.|\[)/);
    }
  }
  const fetchStep = manifest.runs.steps.find(step => step.id === "alerts");
  const workflow = load(".github/workflows/triage-security.yml");
  assert.equal(workflow.name, "Triage · Security · RoboCop");
  assert.equal(workflow.jobs.aggregate.name, "Triage · Security · RoboCop");
  const call = workflow.jobs.aggregate.steps.find(step => step.uses === "./.github/actions/track-security-alerts");
  assert.equal(call.with.feed, "${{ inputs.feed }}");
  assert.equal(call.with["robocop-token"], "${{ steps.codeql-token.outputs.token || steps.dependabot-token.outputs.token }}");
  for (const [input, variable, output] of [
    ["model", "MODEL", "model"],
    ["reasoning-effort", "REASONING_EFFORT", "reasoning_effort"],
    ["max-output-tokens", "MAX_OUTPUT_TOKENS", "max_output_tokens"],
  ]) {
    assert.equal(call.with[input], "${{ vars.AI_REVIEW_" + variable + " }}");
    assert.equal(fetchStep.env[variable], "${{ inputs." + input + " }}");
    assert.equal(draftStep.with[output], "${{ steps.alerts.outputs." + output + " }}");
  }
  assert.equal(draftStep.uses, "./.github/actions/group-security-alerts");
  assert.equal(draftStep.with.alerts_path, "${{ runner.temp }}/security-alerts.json");
  assert.equal(draftStep.if, "steps.alerts.outputs.has_alerts == 'true'");
});

test("only missing sister links request a write token for the affected repositories", async () => {
  const { steps } = load(".github/workflows/triage-security.yml").jobs.aggregate;
  const discovery = steps.find(step => step.id === "sisters");
  const AsyncFunction = (async () => {}).constructor;
  const run = new AsyncFunction("github", "context", "core", "process", "require", discovery.with.script);
  const env = { FEED: "codeql", GITHUB_WORKSPACE: root };
  const outputs = {};
  const core = { info() {}, setOutput(key, value) { outputs[key] = value; } };
  const pairs = [{ left: "A", right: "B" }];
  for (const plan of [null, { repositories: ["notoli", "macromapper"], pairs }]) {
    await run({}, {}, core, { env }, () => ({ findSisters: async () => plan }));
    assert.deepEqual(outputs, plan ? { repositories: "notoli,macromapper", pairs } : {});
  }
});

test("ticket previews and publication use separate repository-scoped tokens", () => {
  const worker = load(".github/workflows/triage-security.yml");
  assert.deepEqual(Object.keys(worker.on), ["workflow_call"]);
  assert.equal(worker.on.workflow_call.inputs.feed.required, true);
  assert.equal(worker.on.workflow_call.inputs.publish.default, false);
  assert.deepEqual(worker.permissions, {});
  const job = worker.jobs.aggregate;
  assert.deepEqual(job.permissions, load(".github/workflows/review-code.yml").permissions);
  assert.equal(job.if, "vars.AGENT_HUB_SECURITY_TRIAGE_ENABLED == 'true' && " +
    "github.ref == format('refs/heads/{0}', github.event.repository.default_branch) && " +
    "(github.event_name == 'schedule' || github.event_name == 'workflow_dispatch')");

  const tokens = job.steps.filter(step => step.uses?.startsWith("actions/create-github-app-token@"));
  assert.equal(tokens.length, 5);
  for (const token of tokens) {
    assert.equal(token.with.owner, "${{ github.repository_owner }}");
    if (!token.id.startsWith("sister-")) {
      assert.equal(token.with.repositories, "${{ github.event.repository.name }}");
    }
    assert.equal(token.with["app-id"], "${{ vars.ROBOCOP_APP_ID }}");
    assert.equal(token.with["private-key"], "${{ secrets.ROBOCOP_PRIVATE_KEY }}");
  }
  function scopes(token) {
    return Object.fromEntries(Object.entries(token.with).filter(([name]) => name.startsWith("permission-")));
  }
  const codeql = tokens.find(step => step.id === "codeql-token");
  assert.equal(codeql.if, "inputs.feed == 'codeql'");
  assert.deepEqual(scopes(codeql), { "permission-issues": "read", "permission-security-events": "read" });
  const dependabot = tokens.find(step => step.id === "dependabot-token");
  assert.equal(dependabot.if, "inputs.feed == 'vulnerability' || inputs.feed == 'malware'");
  assert.deepEqual(scopes(dependabot), { "permission-issues": "read", "permission-vulnerability-alerts": "read" });
  const writer = tokens.find(step => step.id === "publisher-token");
  assert.equal(writer.if, "inputs.publish");
  assert.deepEqual(scopes(writer), { "permission-issues": "write" });

  const reader = tokens.find(step => step.id === "sister-reader");
  assert.equal(reader.if, "inputs.publish && steps.triage.outputs.sister-repositories != ''");
  assert.equal(reader.with.repositories, "${{ steps.triage.outputs.sister-repositories }}");
  assert.deepEqual(scopes(reader), {
    "permission-issues": "read",
    "permission-contents": "${{ inputs.feed == 'codeql' && 'read' || '' }}",
    "permission-security-events": "${{ inputs.feed == 'codeql' && 'read' || '' }}",
    "permission-vulnerability-alerts": "${{ inputs.feed != 'codeql' && 'read' || '' }}",
  });
  const linker = tokens.find(step => step.id === "sister-writer");
  assert.equal(linker.if, "inputs.publish && steps.sisters.outputs.repositories != ''");
  assert.equal(linker.with.repositories, "${{ steps.sisters.outputs.repositories }}");
  assert.deepEqual(scopes(linker), { "permission-issues": "write" });
  assert.equal(manifest.outputs["sister-repositories"].value, "${{ steps.reconcile.outputs.sister-repositories }}");
  const discovery = job.steps.find(step => step.id === "sisters");
  assert.equal(discovery.with["github-token"], "${{ steps.sister-reader.outputs.token }}");
  assert.equal(discovery.env.FEED, "${{ inputs.feed }}");
  const publish = job.steps.find(step => step.env?.SISTER_PAIRS);
  assert.equal(publish.with["github-token"], "${{ steps.sister-writer.outputs.token }}");
  assert.equal(publish.env.SISTER_PAIRS, "${{ steps.sisters.outputs.pairs }}");

  const track = job.steps.find(step => step.uses === "./.github/actions/track-security-alerts");
  assert.equal(track.with.publish, "${{ inputs.publish }}");
  assert.equal(track.with["publisher-token"], "${{ steps.publisher-token.outputs.token }}");
  const action = fs.readFileSync(path.join(root, ".github/actions/track-security-alerts/action.yml"), "utf8");
  assert.match(action, /github-token: \$\{\{ inputs\.robocop-token \}\}/);
  assert.doesNotMatch(action, /PROJECT_TOKEN|PROJECT_ID:|getOctokit/);
});
