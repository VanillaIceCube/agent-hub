"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const YAML = require("yaml");
const read = name => fs.readFileSync(path.join(__dirname, "../../workflows", name), "utf8");

test("compiled Codex jobs have no PR write or installation key and use the pinned implementation", () => {
  const raw = read("agent-review.lock.yml");
  const lock = YAML.parse(raw);
  assert.equal(lock.env.GH_AW_OTEL_METRICS, "false");
  assert.ok(raw.includes('GH_AW_ENGINE_API_HOSTS: "api.openai.com"'));
  for (const job of [lock.jobs.agent, lock.jobs.detection]) {
    const engine = job.steps.find(s => s.env?.CODEX_API_KEY);
    assert.equal(engine.env.CODEX_API_KEY, "${{ secrets.OPENAI_API_KEY }}");
    assert.equal(engine.env.OPENAI_PROJECT_ID, "${{ vars.OPENAI_REVIEWERS_PROJECT_ID }}");
  }
  const manifest = JSON.parse(raw.match(/^# gh-aw-manifest: (.+)$/m)[1]);
  assert.match(raw, /Start with inspect-review kind index/);
  assert.match(raw, /Investigate this pull request as the reviewer/);
  assert.doesNotMatch(raw, /author_file|\{\{#runtime-import|\.github\/workflows\/agent-review\.md/);
  assert.equal(manifest.threat_detection.mode, "enabled");
  assert.ok(raw.includes('GH_AW_DETECTION_CONTINUE_ON_ERROR: "false"'));
  assert.ok(raw.includes('GH_AW_ALLOWED_BOTS: "dependabot[bot]"'));
  assert.ok(manifest.actions.every(a => /^[a-f0-9]{40}$/.test(a.sha)));
  assert.ok(manifest.containers.every(c => c.digest.startsWith("sha256:")));
  assert.doesNotMatch(raw, /PRIVATE_KEY|(?:OBI_WAN|ROBOCOP|CLERK_KENT|LINT_EASTWOOD)_OPENAI_API_KEY|OTEL_EXPORTER_OTLP_ENDPOINT/);
  assert.ok(lock.jobs.agent.steps.some(step => step.with?.ref === "${{ job.workflow_sha }}"));
  assert.ok(lock.jobs.agent.steps.some(step => step["timeout-minutes"] === 10 && step.env?.CODEX_API_KEY));
  for (const job of Object.values(lock.jobs)) {
    for (const [permission, level] of Object.entries(job.permissions || {})) {
      if (level === "write") assert.equal(permission, "id-token");
    }
  }
});

test("one publisher per reviewer behind evidence and draft success", () => {
  for (const role of ["build", "security", "code"]) {
    const { jobs, on, concurrency } = YAML.parse(read("review-" + role + ".yml"));
    assert.deepEqual(Object.keys(on).sort(), ["workflow_call", "workflow_dispatch"]);
    assert.equal(on.workflow_dispatch.inputs.mode.default, "preview");
    assert.match(jobs.evidence.if, /head.repo.full_name == github.repository/);
    assert.match(jobs.sandbox.if, /workflow_dispatch/);
    assert.doesNotMatch(JSON.stringify(jobs.sandbox), /secrets\./);
    assert.equal(jobs.draft.with.role, role);
    assert.equal(jobs.draft.uses, "./.github/workflows/agent-review.lock.yml");
    assert.deepEqual(Object.keys(jobs.draft.secrets), ["OPENAI_API_KEY"]);
    assert.deepEqual(jobs.review.needs, ["evidence", "draft", "handoff"]);
    assert.equal(jobs.handoff.uses, "./.github/workflows/review-handoff.yml");
    assert.equal(concurrency["cancel-in-progress"], false);
    assert.match(jobs.evidence.outputs.collaborate, /inputs.publish && vars.CODEX_COLLABORATION_ENABLED/);
    assert.match(jobs.handoff.if, /needs.evidence.outputs.collaborate == 'true'/);
    assert.equal(jobs.handoff.with.role, role);
    assert.equal(jobs.handoff.secrets.OPENAI_API_KEY, jobs.draft.secrets.OPENAI_API_KEY);
    const publishers = jobs.review.steps.filter(step => step.uses === "./.github/actions/publish-ai-review");
    assert.equal(publishers.length, 1);
    assert.equal(publishers[0].with.role, role);
    assert.equal(publishers[0].with.session, jobs.handoff.with.session);
    assert.doesNotMatch(JSON.stringify([jobs.evidence, jobs.sandbox, jobs.review]), /OPENAI_API_KEY/);
    assert.equal(publishers[0].with.digest, "${{ needs.handoff.outputs.digest }}");
    assert.equal(publishers[0].with.app_slug, "${{ steps.publisher-token.outputs.app-slug }}");
    assert.equal(publishers[0].with.evidence_token, "${{ github.token }}");
    assert.match(publishers[0].with.github_token, /publisher-token/);
    assert.match(jobs.review.steps.find(step => step.id === "publisher-token").if, /inputs.publish.*preview/);
  }
});

test("publication loads only this attempt and the final consultation before delivering the review", () => {
  const { limits } = require("../../../agents/shared/core/scripts/policy");
  const { steps } = YAML.parse(read("../actions/publish-ai-review/action.yml")).runs;
  const suffix = "-${{ inputs.role }}-${{ github.run_attempt }}";
  const final = suffix + "-r" + limits.rounds;
  const downloads = steps.filter(s => s.uses?.startsWith("actions/download-artifact@"));
  assert.deepEqual(downloads.map(s => [s.with.path, s.with.name, s.if]), [
    ["candidate", "review-output" + suffix, undefined],
    ["evidence", "triage-input" + final, "inputs.digest != ''"],
    ["answers", "triage-output" + final, "inputs.digest != ''"],
  ]);
  assert.doesNotMatch(JSON.stringify(steps), /OPENAI_API_KEY/);
  const delivery = steps.find(s => s.env?.EVIDENCE_TOKEN);
  assert.equal(delivery.if, "fromJSON(inputs.session).mode != 'reply'");
  assert.equal(delivery.env.REVIEW_BODY, "${{ steps.final.outputs.review }}");
  assert.ok(steps.some(s => s.if === "steps.final.outputs.incomplete == 'true'" && s.run === "exit 1"));
});
