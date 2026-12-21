"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { prepare, collectEvidence, resourcesFor } = require("../../scripts/prepare-review");
const target = { repository: "VanillaIceCube/agent-hub", id: 1474964210, base: "a".repeat(40), head: "b".repeat(40),
  pr: 17, run: 82, attempt: 1 };

function fixture(c = target) {
  const repo = { id: c.id, full_name: c.repository, private: false };
  const pr = { state: "open", number: c.pr, head: { sha: c.head, repo }, base: { sha: c.base, repo } };
  const run = {
    id: c.run, head_sha: c.head, repository: repo, run_attempt: c.attempt, status: "completed",
    event: "pull_request", path: ".github/workflows/ci-orchestrator.yml", created_at: "2026-12-17T01:00:00Z",
  };
  const job = { id: 19, name: "Tests / Backend", run_id: c.run, run_attempt: c.attempt, head_sha: c.head,
    status: "completed", conclusion: "failure" };
  const jobs = { total_count: 3, jobs: [job, { ...job, name: "Dependabot Policy" },
    { ...job, name: "AI Code Review / Obi-Wan Code-nobi code review" }] };
  const artifact = { id: 41, name: "diagnostics", expired: true, workflow_run: run };
  const inventory = { total_count: 1, artifacts: [artifact] };
  const reviews = [
    { id: 1, submitted_at: "2026-12-16T17:00:00Z", body: "Earlier finding" },
    { id: 2, submitted_at: "2026-12-17T01:00:00Z", body: "Historical answer" },
  ];
  const routes = new Map([
    ["pulls/" + c.pr, pr], ["actions/runs/" + c.run, run],
    ["actions/runs/" + c.run + "/attempts/" + c.attempt + "/jobs?per_page=100", jobs],
    ["actions/runs/" + c.run + "/artifacts?per_page=100", inventory],
    ["pulls/" + c.pr + "/reviews?per_page=100", reviews],
    ["pulls/" + c.pr + "/comments?per_page=100", []], ["issues/" + c.pr + "/comments?per_page=100", []],
  ]);
  const read = route => {
    assert.ok(route.startsWith(c.repository + "/"));
    const value = routes.get(route.slice(c.repository.length + 1));
    assert.ok(value, route);
    return value;
  };
  return { pr, run, job, jobs, artifact, inventory, reviews, read };
}

test("indexed discussion includes new comments while attempt-unverified artifacts remain advisory", async () => {
  {
    const result = await collectEvidence(target, fixture(target).read);
    assert.deepEqual(result.discussion.map(item => item.key), ["review-1", "review-2"]);
    assert.deepEqual(result.checks.map(job => job.conclusion), ["failure"]);
    assert.equal(result.artifacts[0].expired, true);
    assert.equal(result.artifacts[0].attempt, "unverified");
  }
});

test("only reviewer jobs and downstream results are excluded from CI evidence", async () => {
  const { jobs, job, read } = fixture();
  jobs.jobs.push(...["Required CI", "AI Security Review / Evidence", "AI Build Sheriff Review",
    "Tests / RoboCop reviewer", "Tests / Obi-Wan and Lint Eastwood"].map(name => ({ ...job, name })));
  jobs.total_count = jobs.jobs.length;
  const { checks } = await collectEvidence(target, read);
  assert.deepEqual(checks.map(check => check.name), [
    "Tests / Backend", "Tests / RoboCop reviewer", "Tests / Obi-Wan and Lint Eastwood",
  ]);
});

test("a queued workflow can supply evidence only for the matching attempt", async () => {
  const { run, job, read } = fixture();
  run.status = "queued";
  const evidence = await collectEvidence(target, read);
  assert.deepEqual(evidence.checks.map(check => check.name), ["Tests / Backend"]);
  job.run_attempt++;
  await assert.rejects(collectEvidence(target, read), /mismatched jobs/);
});

test("rejects foreign inputs, stale commits, wrong attempts, partial results and substituted artifacts", async () => {
  for (const override of [{ repository: "other/agent-hub" }, { pr: "../other" }, { head: "HEAD" }, { attempt: 0 }]) {
    await assert.rejects(collectEvidence({ ...target, ...override }, assert.fail), /Invalid review target/);
  }
  for (const change of [
    f => f.pr.head.repo.id++, f => f.pr.base.repo.private = true, f => f.pr.head.sha = "stale",
    f => f.pr.base.sha = "wrong", f => f.run.event = "push", f => f.run.path = "other",
    f => f.run.status = "unknown", f => f.run.run_attempt++, f => f.job.run_id++, f => f.job.run_attempt++,
    f => f.job.head_sha = "other", f => f.jobs.total_count++, f => f.inventory.total_count++,
    f => f.artifact.workflow_run = { id: 7 }, f => f.reviews.length = 100,
  ]) {
    const f = fixture();
    change(f);
    await assert.rejects(collectEvidence(target, f.read),
      /PR changed|Unexpected workflow|mismatched jobs|artifact|Incomplete discussion/);
  }
});


test("build gate results and filtered failure logs reach the evidence snapshot", () => {
  const resources = resourcesFor("build", target, { lint_result: "failure",
    lint_evidence: JSON.stringify({ private: "internal", lint_log: "error ghp_dummy" }) }, { RUNNER_TEMP: __dirname });
  assert.deepEqual(resources.gates, { lint_result: "failure", test_result: "missing" });
  assert.deepEqual(resources.lint_evidence, { lint_log: "error [credential omitted]" });
});

test("foreign synthetic merge parents are rejected", async () => {
  const { read } = fixture();
  const tested = "d".repeat(40);
  await assert.rejects(collectEvidence({ ...target, tested }, route => route.endsWith(tested)
    ? { sha: tested, parents: [{ sha: target.head }, { sha: target.base }] } : read(route)), /parents/);
});

test("a same-repo PR reaches a non-publishing Codex draft with no installation write token", async t => {
  const { temporaryDirectory } = require("../../../agents/shared/tests/fixtures/temporary-directory");
  const { resolveReview } = require("../../actions/resolve-review/resolve-review");
  const { restore, finalize } = require("../../scripts/review-session");
  const { handle } = require("../../scripts/inspect-review");
  const { submit } = require("../../scripts/submit-review");
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  const root = temporaryDirectory(t);
  process.chdir(root);
  const { pr, read } = fixture();
  const repo = { owner: "VanillaIceCube", repo: "agent-hub" };
  const repository = { ...pr.base.repo, default_branch: "main" };
  pr.user = { login: "maintainer" };
  pr.base.ref = "main";
  const context = { eventName: "pull_request", payload: { repository, pull_request: pr },
    repo, sha: target.head, runId: target.run };
  const github = { request: async route => ({ data: read(route.slice("GET /repos/".length)) }),
    rest: { pulls: { get: async () => ({ data: pr }) } } };
  const app = { rest: { users: { getByUsername: async () =>
    ({ data: { type: "Bot", login: "code[bot]", id: 55 } }) } } };
  const outputs = {};
  const core = { info() {}, setOutput(key, value) { outputs[key] = String(value); } };
  const env = { GITHUB_REPOSITORY: target.repository, GITHUB_RUN_ATTEMPT: "1", GITHUB_RUN_ID: "82",
    REVIEW_INPUTS: '{"publish":false}', ROLE: "code", APP_ID: "4276219", APP_SLUG: "code",
    ENABLED: "true", WORKFLOW_SHA: "c".repeat(40),
    TRUNCATED: "false", RUNNER_TEMP: root, PUBLISH: "false" };
  await resolveReview({ github, context, core }, env);
  restore(context);
  await prepare({ github, context, core, app }, env);
  fs.mkdirSync("evidence");
  fs.renameSync("snapshot.json", "evidence/snapshot.json");
  fs.writeFileSync("evidence/diff.txt", "A2: return true");
  for (const kind of ["index", "checks", "diff", "resource"]) handle(root, { INPUT_KIND: kind, INPUT_SELECTOR: "gates" });
  submit(root, JSON.stringify({ event: "APPROVE", head: target.head, summary: "Confirmed", evidence: ["app.js L2"],
    actions: [], findings: [], missing: [] }));
  fs.mkdirSync("candidate");
  fs.renameSync("draft.json", "candidate/draft.json");
  t.mock.method(globalThis, "fetch", assert.fail);
  const runtime = { github, context, core };
  const session = JSON.parse(outputs.session);
  const changed = { ...session, target: { ...session.target, tested: "d".repeat(40) } };
  await assert.rejects(finalize(runtime, { ...env, SESSION: JSON.stringify(changed) }), /Foreign candidate/);
  await finalize(runtime, { ...env, SESSION: outputs.session });
  assert.equal(JSON.parse(outputs.review).event, "APPROVE");
  assert.equal(outputs.incomplete, "false");
  assert.equal(session.reviewer.login, "code[bot]");
});
