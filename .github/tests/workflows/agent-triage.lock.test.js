"use strict";

const fs = require("node:fs");
const path = require("node:path");
const YAML = require("yaml");
const test = require("node:test");
const assert = require("node:assert/strict");
const read = name => fs.readFileSync(path.join(__dirname, "../../workflows", name + ".yml"), "utf8");
const load = name => YAML.parse(read(name));

test("the compiled triage workflow only accepts workflow calls and returns a decision", () => {
  const raw = read("agent-triage.lock");
  const lock = YAML.parse(raw);
  assert.equal(lock.env.GH_AW_OTEL_METRICS, "false");
  assert.ok(raw.includes('GH_AW_ENGINE_API_HOSTS: "api.openai.com"'));
  for (const job of [lock.jobs.agent, lock.jobs.detection]) {
    const engine = job.steps.find(s => s.env?.CODEX_API_KEY);
    assert.equal(engine.env.CODEX_API_KEY, "${{ secrets.OPENAI_API_KEY }}");
    assert.equal(engine.env.OPENAI_PROJECT_ID, "${{ vars.OPENAI_REVIEWERS_PROJECT_ID }}");
  }
  assert.deepEqual(Object.keys(lock.on), ["workflow_call"]);
  assert.match(raw, /GH_AW_DETECTION_CONTINUE_ON_ERROR: "false"/);
  assert.match(raw, /node .github\/scripts\/triage-task.js verify/);
  assert.match(raw, /Call read-task first/);
  assert.equal(lock.on.workflow_call.inputs.suffix.default, "");
  for (const direction of ["input", "output"]) {
    assert.ok(raw.includes("triage-" + direction + "-${{ inputs.role }}-${{ github.run_attempt }}${{ inputs.suffix }}"));
  }
  assert.ok(raw.includes('GH_AW_ALLOWED_BOTS: "dependabot[bot],clerk-kent-bookkeeper[bot]"'));
  assert.doesNotMatch(raw, /PRIVATE_KEY|PROJECT_TOKEN|(?:OBI_WAN|ROBOCOP|CLERK_KENT|LINT_EASTWOOD)_OPENAI_API_KEY|#runtime-import/);
  const manifest = JSON.parse(raw.match(/^# gh-aw-manifest: (.+)$/m)[1]);
  assert.ok(manifest.actions.every(a => /^[a-f0-9]{40}$/.test(a.sha)));
  assert.ok(manifest.containers.every(c => c.digest.startsWith("sha256:")));
  for (const [file, role] of [["triage-security", "alerts"], ["triage-issues", "issues"]]) {
    const { intake, draft, aggregate, publish } = load(file).jobs;
    assert.ok(intake.if.includes(role === "issues" ? "AGENT_HUB_ISSUE_TRIAGE_ENABLED" : "AGENT_HUB_SECURITY_TRIAGE_ENABLED"));
    assert.equal(draft.with.role, role);
    assert.equal(draft.uses, "./.github/workflows/agent-triage.lock.yml");
    assert.deepEqual(Object.keys(draft.secrets), ["OPENAI_API_KEY"]);
    assert.equal(draft.needs, "intake");
    assert.doesNotMatch(JSON.stringify([intake, aggregate, publish]), /OPENAI_API_KEY/);
    const delivery = aggregate || publish;
    assert.deepEqual(delivery.needs, ["intake", "draft"]);
    assert.equal(intake.outputs.implementation, "${{ job.workflow_sha }}");
    assert.equal(intake.steps.find(s => s.id === "prepare").env.IMPLEMENTATION, intake.outputs.implementation);
    assert.equal(draft.with.implementation, "${{ needs.intake.outputs.implementation }}");
    assert.equal(delivery.env.IMPLEMENTATION, draft.with.implementation);
    assert.equal(delivery.steps[0].env.ACTUAL, "${{ job.workflow_sha }}");
    assert.equal(delivery.steps[0].run, 'test "$ACTUAL" = "$IMPLEMENTATION"');
    for (const job of Object.values(lock.jobs)) {
      for (const [key, permission] of Object.entries(job.permissions || {})) {
        assert.equal(draft.permissions[key], permission);
        if (permission === "write") assert.equal(key, "id-token");
      }
    }
  }
});
