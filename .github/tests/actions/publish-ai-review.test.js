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
const comment = { ...approval, verdict: "COMMENT", summary: "Consider adding an empty-list example to the guide." };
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
  for (const review of [result, approval, comment, { ...approval, verdict: "INCOMPLETE", summary: "\n# injected\n<img>" }]) {
    const run = client();
    await report(run, { ...env, REVIEW: JSON.stringify(review), PUBLISH: "false" });
    assert.ok(run.core.rendered.includes(pr.head.sha));
    assert.doesNotMatch(run.core.rendered, /^# injected|^<img>/m);
    assert.equal(!!run.core.failure, review === result || review.verdict === "INCOMPLETE");
    assert.match(run.core.rendered, run.core.failure ? /BLOCKED/ : /PASSED/);
    assert.match(run.core.rendered, /Preview only/);
  }
});

test("publishes a native review against the expected commit and verifies the App response", async () => {
  for (const [review, state] of [[result, "CHANGES_REQUESTED"], [approval, "APPROVED"], [comment, "COMMENTED"]]) {
    const run = client();
    let writes = 0;
    run.github.rest.pulls.createReview = async request => {
      writes++;
      assert.equal(request.commit_id, pr.head.sha);
      assert.equal(request.event, review.verdict);
      assert.ok(request.body.includes(review.summary));
      assert.equal(request.pull_number, 638);
      assert.deepEqual(request.comments, review.findings.map(item => ({ ...item, side: "RIGHT" })));
      return { data: { user: { login: "reviewer[bot]" }, commit_id: request.commit_id, state } };
    };
    await report(run, { ...env, REVIEW: JSON.stringify(review) });
    assert.equal(writes, 1);
    assert.match(run.core.rendered, /Published/);
    assert.match(run.core.rendered, review === result ? /BLOCKED/ : /PASSED/);
    assert.equal(!!run.core.failure, review === result);
  }
});

test("a rejected approval shows the actual gate and never posts a passing review", async () => {
  for (const verdict of ["APPROVE", "COMMENT"]) {
    const run = client();
    run.github.rest.pulls.createReview = async () => assert.fail("Unexpected publication");
    await report(run, { ...env, REVIEWER: "robo-cop", ELIGIBLE: "false", BLOCKERS: "Malware scan did not pass",
      REVIEW: JSON.stringify({ ...approval, verdict }) });
    assert.match(run.core.rendered, /BLOCKED.*Proposed verdict.*Publication withheld/);
    assert.ok(run.core.rendered.includes(verdict));
    assert.match(run.core.rendered, /Malware scan did not pass/);
    assert.ok(run.core.failure);
  }
});

test("a comment must be confirmed as a comment on the reviewed head", async () => {
  const run = client();
  run.github.rest.pulls.createReview = async () => ({
    data: { user: { login: "reviewer[bot]" }, commit_id: pr.head.sha, state: "APPROVED" },
  });
  await assert.rejects(report(run, { ...env, REVIEW: JSON.stringify(comment) }), /did not confirm/);
  assert.match(run.core.rendered, /BLOCKED.*COMMENT.*Publication unconfirmed/);
  assert.doesNotMatch(run.core.rendered, /Published/);
});

test("comments cannot bypass missing evidence or a required major upgrade brief", async () => {
  for (const patch of [{ MAJOR: "true" }, { ELIGIBLE: "" }, { REVIEWER: "robo-cop", ELIGIBLE: "false" },
    { REVIEWER: "lint-eastwood", ELIGIBLE: "false" }]) {
    const run = client();
    await report(run, { ...env, REVIEW: JSON.stringify(comment), ...patch });
    assert.ok(run.core.failure);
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
  const outside = { ...result, findings: [{ ...finding, line: 41 }] };
  await assert.rejects(report(client(), { ...env, REVIEW: JSON.stringify(outside) }), /outside/);
  const contradictory = { ...result, verdict: "APPROVE" };
  await assert.rejects(report(client(), { ...env, REVIEW: JSON.stringify(contradictory) }), /contradict/);
});
