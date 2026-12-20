"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const YAML = require("yaml");
const read = name => fs.readFileSync(path.join(__dirname, "../../workflows", name), "utf8");

test("compiled Codex jobs have no PR write or installation key and use the pinned implementation", () => {
  const raw = read("codex-review.lock.yml");
  const lock = YAML.parse(raw);
  const manifest = JSON.parse(raw.match(/^# gh-aw-manifest: (.+)$/m)[1]);
  assert.match(raw, /Start with inspect-review kind index/);
  assert.match(raw, /Investigate this pull request as the reviewer/);
  assert.doesNotMatch(raw, /author_file|\{\{#runtime-import|\.github\/workflows\/codex-review\.md/);
  assert.equal(manifest.threat_detection.mode, "enabled");
  assert.ok(raw.includes('GH_AW_DETECTION_CONTINUE_ON_ERROR: "false"'));
  assert.ok(raw.includes('GH_AW_ALLOWED_BOTS: "dependabot[bot]"'));
  assert.ok(manifest.actions.every(a => /^[a-f0-9]{40}$/.test(a.sha)));
  assert.ok(manifest.containers.every(c => c.digest.startsWith("sha256:")));
  assert.doesNotMatch(raw, /PRIVATE_KEY|_OPENAI_API_KEY|OTEL_EXPORTER_OTLP_ENDPOINT/);
  assert.ok(lock.jobs.agent.steps.some(step => step.with?.ref === "${{ job.workflow_sha }}"));
  assert.ok(lock.jobs.agent.steps.some(step => step["timeout-minutes"] === 10 && step.env?.CODEX_API_KEY));
  for (const job of Object.values(lock.jobs)) {
    for (const [permission, level] of Object.entries(job.permissions || {})) {
      if (level === "write") assert.equal(permission, "id-token");
    }
  }
  assert.ok(raw.includes("vars.REVIEW_GATEWAY_HOST"));
});

test("one publisher per reviewer behind evidence and draft success", () => {
  for (const role of ["build", "security", "code"]) {
    const { jobs, on } = YAML.parse(read("review-" + role + ".yml"));
    assert.deepEqual(Object.keys(on).sort(), ["workflow_call", "workflow_dispatch"]);
    assert.equal(on.workflow_dispatch.inputs.mode.default, "preview");
    assert.match(jobs.evidence.if, /head.repo.full_name == github.repository/);
    assert.match(jobs.sandbox.if, /workflow_dispatch/);
    assert.doesNotMatch(JSON.stringify(jobs.sandbox), /secrets\./);
    assert.equal(jobs.draft.with.role, role);
    assert.equal(jobs.draft.uses, "./.github/workflows/codex-review.lock.yml");
    assert.deepEqual(Object.keys(jobs.draft.secrets), ["REVIEW_KEY"]);
    assert.deepEqual(jobs.review.needs, ["evidence", "draft", "handoff"]);
    assert.equal(jobs.handoff.uses, "./.github/workflows/review-handoff.yml");
    assert.match(jobs.handoff.if, /inputs.publish && vars.CODEX_COLLABORATION_ENABLED/);
    assert.equal(jobs.handoff.with.role, role);
    assert.equal(jobs.handoff.secrets.REVIEW_KEY, jobs.draft.secrets.REVIEW_KEY);
    for (const direction of ["input", "output"]) {
      assert.ok(jobs.review.steps.some(step => step.with?.name ===
        "triage-" + direction + "-" + role + "-${{ github.run_attempt }}-r3"));
    }
    const publishers = jobs.review.steps.filter(step => step.uses === "./.github/actions/publish-ai-review");
    assert.equal(publishers.length, 1);
    assert.equal(publishers[0].with.evidence_token, "${{ github.token }}");
    assert.match(publishers[0].with.github_token, /publisher-token/);
    assert.match(jobs.review.steps.find(step => step.id === "publisher-token").if, /inputs.publish.*preview/);
  }
});
