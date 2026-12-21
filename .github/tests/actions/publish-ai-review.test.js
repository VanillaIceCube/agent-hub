"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const YAML = require("yaml");
const path = require("node:path");
const { client, pr } = require("../../../agents/shared/tests/fixtures/review");
const report = require("../../actions/publish-ai-review/publish-ai-review");

const finding = { path: "src/app.js", line: 42, body: "An empty list throws." };
const result = { verdict: "REQUEST_CHANGES", summary: "Check empty lists.", findings: [finding], major_upgrade_brief: null };
const approval = { ...result, verdict: "APPROVE", findings: [] };
const env = { REVIEWER: "obi-wan", ELIGIBLE: "true", REVIEW: JSON.stringify(result), PUBLISH: "true", APP_SLUG: "reviewer" };

test("only live reviews create App tokens, and data never enters the script source", () => {
  const action = YAML.parse(fs.readFileSync(path.join(__dirname, "../../actions/publish-ai-review/action.yml"), "utf8"));
  const [token, post] = action.runs.steps;
  assert.equal(token.if, "inputs.publish == 'true'");
  assert.equal(token.with.repositories, "${{ github.event.repository.name }}");
  assert.equal(token.with["permission-pull-requests"], "write");
  assert.doesNotMatch(post.with.script, /\$\{\{/);
});

test("dry runs report findings without writing and still block on changes", async () => {
  for (const review of [result, approval, { ...approval, verdict: "INCOMPLETE", summary: "\n# injected\n<img>" }]) {
    const run = client();
    await report(run, { ...env, REVIEW: JSON.stringify(review), PUBLISH: "false" });
    assert.ok(run.core.rendered.includes(pr.head.sha));
    assert.doesNotMatch(run.core.rendered, /^# injected|^<img>/m);
    assert.equal(!!run.core.failure, review.verdict !== "APPROVE");
  }
});

test("publishes a native review against the expected commit and verifies the App response", async () => {
  for (const review of [result, approval]) {
    const run = client();
    let writes = 0;
    run.github.rest.pulls.createReview = async request => {
      writes++;
      assert.equal(request.commit_id, pr.head.sha);
      assert.equal(request.event, review.verdict);
      assert.equal(request.pull_number, 638);
      assert.deepEqual(request.comments, review.findings.map(item => ({ ...item, side: "RIGHT" })));
      return { data: { user: { login: "reviewer[bot]" }, commit_id: request.commit_id,
        state: review === approval ? "APPROVED" : "CHANGES_REQUESTED" } };
    };
    await report(run, { ...env, REVIEW: JSON.stringify(review) });
    assert.equal(writes, 1);
    assert.equal(!!run.core.failure, review !== approval);
  }
});

test("a missing brief, failed security checks and incomplete investigations cannot approve", async () => {
  for (const patch of [{ MAJOR: "true" }, { REVIEWER: "robo-cop", ELIGIBLE: "false" }, { ELIGIBLE: "" },
    { REVIEW: JSON.stringify({ ...approval, verdict: "INCOMPLETE" }) }]) {
    const run = client();
    await report(run, { ...env, REVIEW: JSON.stringify(approval), ...patch });
    assert.ok(run.core.failure);
  }
});

test("refuses stale reviews, invalid coordinates, self reviews and contradictory verdicts", async () => {
  await assert.rejects(report(client({ ...pr, base: { ...pr.base, sha: pr.head.sha } }), env), /revisions/);
  await assert.rejects(report(client({ ...pr, user: { login: "reviewer[bot]" } }), env), /identity/);
  const moving = client();
  let calls = 0;
  moving.github.rest.pulls.get = async () => ({ data: calls++ ? { ...pr, head: { ...pr.head, sha: pr.base.sha } } : pr });
  await assert.rejects(report(moving, env), /revisions/);
  for (const raw of ["", "{", "a".repeat(48001), "null", ...[
    { verdict: "APPROVE" }, { verdict: "ACCEPT" }, { findings: [] }, { summary: " " },
    { findings: [{ ...finding, line: 0 }] }, { findings: [{ ...finding, line: 41 }] },
    { extra: true }, { major_upgrade_brief: {} },
  ].map(change => JSON.stringify({ ...result, ...change }))]) {
    await assert.rejects(report(client(), { ...env, REVIEW: raw }), /review|verdict|JSON|outside|brief/i);
  }
});
