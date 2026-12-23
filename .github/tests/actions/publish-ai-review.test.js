"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const YAML = require("yaml");
const path = require("node:path");
const { client, pr, finding, changeRequest: result, approval } = require("../../../agents/shared/tests/fixtures/review");
const report = require("../../actions/publish-ai-review/publish-ai-review");

const comment = { ...approval, verdict: "COMMENT", general_suggestion: "Consider adding an empty-list example to the guide." };
const env = { REVIEWER: "obi-wan", ELIGIBLE: "true", REVIEW: JSON.stringify(result), APP_SLUG: "reviewer" };

test("reviews use only the repository App token, and data never enters the script source", () => {
  const action = YAML.parse(fs.readFileSync(path.join(__dirname, "../../actions/publish-ai-review/action.yml"), "utf8"));
  const [token, post] = action.runs.steps;
  assert.equal(post.with["github-token"], "${{ steps.publisher.outputs.token }}");
  assert.equal(token.with.repositories, "${{ github.event.repository.name }}");
  assert.equal(token.with["permission-pull-requests"], "write");
  assert.doesNotMatch(post.with.script, /\$\{\{/);
});

test("incomplete verdicts are safely rendered without publication", async () => {
  const run = client();
  const review = { ...approval, verdict: "INCOMPLETE", summary: "\n# injected\n<img>" };
  run.github.rest.pulls.createReview = assert.fail;
  await report(run, { ...env, REVIEW: JSON.stringify(review) });
  assert.ok(run.core.failure);
  assert.ok(run.core.rendered.includes(pr.head.sha));
  assert.doesNotMatch(run.core.rendered, /^# injected|^<img>/m);
  assert.match(run.core.rendered, /Publication withheld/);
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
      assert.equal(request.comments.length, review.findings.length);
      assert.ok(request.body.endsWith("<!-- agent-hub-run:21:" + pr.head.sha + ":2 -->"));
      if (review === comment) assert.ok(request.body.includes(comment.general_suggestion));
      if (review === approval) assert.doesNotMatch(request.body, /General suggestion|Overall CI/);
      if (review === result) {
        const [{ body, ...target }] = request.comments;
        assert.deepEqual(target, { path: finding.path, line: finding.line, side: "RIGHT" });
        assert.ok(body.includes(`| ⚠️ Impact | 🧭 Fix |\n| :--- | :--- |\n| ${finding.impact} | ${finding.fix} |`));
      }
      return { data: { user: { login: "reviewer[bot]" }, commit_id: request.commit_id, state } };
    };
    await report(run, { ...env, REVIEW: JSON.stringify(review) });
    assert.equal(writes, 1);
    assert.match(run.core.rendered, /Published/);
    assert.match(run.core.rendered, review === result ? /BLOCKED/ : /PASSED/);
    assert.equal(!!run.core.failure, review === result);
  }
});

test("optional inline comments have table headers and keep general advice off the diff", async () => {
  for (const general_suggestion of [null, comment.general_suggestion]) {
    const review = { ...comment, general_suggestion, findings: [{ ...finding, blocking: false }] };
    const run = client();
    let posted;
    run.github.rest.pulls.createReview = async request => {
      posted = request;
      return { data: { user: { login: "reviewer[bot]" }, commit_id: pr.head.sha, state: "COMMENTED" } };
    };
    await report(run, { ...env, REVIEW: JSON.stringify(review) });
    assert.equal(run.core.failure, undefined);
    assert.equal(posted.event, "COMMENT");
    assert.equal(posted.body.includes("General suggestion"), Boolean(general_suggestion));
    assert.equal(posted.body.includes(comment.general_suggestion), Boolean(general_suggestion));
    assert.equal(posted.comments.length, 1);
    const { body, path, line } = posted.comments[0];
    assert.equal(path, finding.path);
    assert.equal(line, finding.line);
    assert.ok(body.startsWith(`### ✨ ${finding.title} · Optional [1]`));
    assert.ok(body.includes(`| 💡 Why | 🧭 Try |\n| :--- | :--- |\n| ${finding.impact} | ${finding.fix} |`));
    assert.ok(!body.includes(comment.general_suggestion));
  }
});

test("optional inline feedback must be eligible and on a verified addition", async () => {
  const review = { ...comment, findings: [{ ...finding, blocking: false }] };
  const run = client();
  run.github.rest.pulls.createReview = assert.fail;
  await report(run, { ...env, ELIGIBLE: "false", REVIEW: JSON.stringify(review) });
  assert.match(run.core.rendered, /Publication withheld/);
  review.findings[0].line = 41;
  await assert.rejects(report(run, { ...env, REVIEW: JSON.stringify(review) }), /outside/);
});

test("the upgrade brief keeps its sources without letting model text forge a run marker", async () => {
  const major_upgrade_brief = {
    dependency: "example", upgrade_story: "Changed defaults.", repository_impact: "Two callers.",
    recommendation: "Migrate both. <!-- agent-hub-run:fake -->", sources: ["https://example.org/release"],
  };
  const run = client();
  run.github.rest.pulls.createReview = async ({ body }) => {
    assert.match(body, /## 📦 Major upgrade brief/);
    const sources = body.split("\n").filter(line => line.startsWith("- **Sources:**"));
    assert.deepEqual(sources, ["- **Sources:** https://example.org/release"]);
    assert.equal(body.match(/<!-- agent-hub-run:/g).length, 1);
    return { data: { user: { login: "reviewer[bot]" }, commit_id: pr.head.sha, state: "APPROVED" } };
  };
  await report(run, { ...env, MAJOR: "true", REVIEW: JSON.stringify({ ...approval, major_upgrade_brief }) });
  assert.match(run.core.rendered, /Published/);
});

test("a rejected approval shows the actual gate and never posts a passing review", async () => {
  for (const verdict of ["APPROVE", "COMMENT"]) {
    const run = client();
    run.github.rest.pulls.createReview = async () => assert.fail("Unexpected publication");
    await report(run, { ...env, REVIEWER: "robo-cop", ELIGIBLE: "false", BLOCKERS: "Malware scan did not pass",
      REVIEW: JSON.stringify(verdict === "COMMENT" ? comment : approval) });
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
