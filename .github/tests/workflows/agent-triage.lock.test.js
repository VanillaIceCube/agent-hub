"use strict";

const fs = require("node:fs");
const path = require("node:path");
const YAML = require("yaml");
const test = require("node:test");
const assert = require("node:assert/strict");
const read = name => fs.readFileSync(path.join(__dirname, "../../workflows", name + ".yml"), "utf8");
const load = name => YAML.parse(read(name));

test("the compiled triage workflow only accepts metered workflow calls and returns a decision", () => {
  const raw = read("agent-triage.lock");
  const lock = YAML.parse(raw);
  assert.deepEqual(Object.keys(lock.on), ["workflow_call"]);
  assert.match(raw, /GH_AW_DETECTION_CONTINUE_ON_ERROR: "false"/);
  assert.match(raw, /node .github\/scripts\/triage-task.js verify/);
  assert.match(raw, /Call read-task first/);
  assert.equal(lock.on.workflow_call.inputs.suffix.default, "");
  for (const direction of ["input", "output"]) {
    assert.ok(raw.includes("triage-" + direction + "-${{ inputs.role }}-${{ github.run_attempt }}${{ inputs.suffix }}"));
  }
  assert.ok(raw.includes('GH_AW_ALLOWED_BOTS: "dependabot[bot],clerk-kent-bookkeeper[bot]"'));
  assert.doesNotMatch(raw, /PRIVATE_KEY|PROJECT_TOKEN|_OPENAI_API_KEY|#runtime-import/);
  const manifest = JSON.parse(raw.match(/^# gh-aw-manifest: (.+)$/m)[1]);
  assert.ok(manifest.actions.every(a => /^[a-f0-9]{40}$/.test(a.sha)));
  assert.ok(manifest.containers.every(c => c.digest.startsWith("sha256:")));
  for (const [file, role] of [["triage-security", "alerts"], ["triage-issues", "issues"]]) {
    const { intake, draft, aggregate, publish } = load(file).jobs;
    assert.match(intake.if, /CODEX_TRIAGE_ENABLED/);
    assert.equal(intake.steps[0].env.METRICS, "${{ vars.GH_AW_OTEL_METRICS }}");
    assert.equal(intake.steps[0].run, 'test "$METRICS" = false');
    assert.equal(draft.with.role, role);
    assert.equal(draft.uses, "./.github/workflows/agent-triage.lock.yml");
    assert.deepEqual(Object.keys(draft.secrets), ["TRIAGE_KEY"]);
    assert.equal(draft.needs, "intake");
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
