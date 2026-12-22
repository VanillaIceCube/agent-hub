"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const { collect, diagnostics, secretLocations } = require("../../actions/run-codex-review/review-evidence");
const { temporaryDirectory } = require("../../../agents/shared/tests/fixtures/temporary-directory");

const pr = { id: 123, name: "VanillaIceCube/notoli", number: 14, head: "e".repeat(40) };
const target = { owner: "VanillaIceCube", repo: "notoli" };

test("only recent, matching, explicitly scoped operational facts cross the boundary", t => {
  const warnings = t.mock.method(console, "warn", () => {});
  const now = Date.parse("2026-12-21T10:15:00Z");
  const record = { service: pr.name, environment: "production", head: pr.head, operation: "storage",
    observedAt: "2026-12-21T10:00:00Z", expires: "2026-12-21T10:30:00Z", windowMinutes: 20,
    values: { pendingMigrations: 2, schemaMatches: false } };
  const read = patch => diagnostics(JSON.stringify([{ ...record, ...patch }]), pr, now);
  assert.deepEqual(read({})[0].values, record.values);
  for (const patch of [{ service: "another" }, { head: "stale" }, { windowMinutes: 61 },
    { operation: "shell" }, { values: { backupAgeMinutes: "42" } }, { values: { email: "private" } },
    { values: { pendingMigrations: true } }, { values: { schemaMatches: 17 } },
    { operation: "ingress", values: { redirectLayer: false } }, { operation: "mail", values: { sent: 1.5 } },
    { expires: "2026-12-21T10:15:00Z" }, { observedAt: "2026-12-21T10:20:00Z" }]) {
    assert.deepEqual(read(patch), []);
  }
  assert.deepEqual(diagnostics("", pr), []);
  const mixed = diagnostics(JSON.stringify([null, record, { ...record, values: { unknown: "private" } }]), pr, now);
  assert.deepEqual(mixed, read({}));
  for (const invalid of ["private", "{}", JSON.stringify(Array(31).fill(record))]) {
    const before = warnings.mock.callCount();
    assert.deepEqual(diagnostics(invalid, pr, now), []);
    assert.equal(warnings.mock.callCount(), before + 1);
  }
  assert.doesNotMatch(JSON.stringify(warnings.mock.calls.map(call => call.arguments)), /private/);
});

test("keeps attempt and pending state, withholds reviewer jobs, and records unavailable evidence", async t => {
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  process.chdir(temporaryDirectory(t));
  t.mock.method(global, "fetch", async () => new Response(null, { status: 403 }));
  const repo = { id: pr.id, full_name: pr.name };
  const run = { id: 11, path: ".github/workflows/ci-orchestrator.yml", event: "pull_request",
    head_repository: repo, repository: repo, run_attempt: 2, head_sha: pr.head };
  const job = { id: 13, run_id: 11, head_sha: pr.head, run_attempt: 2,
    name: "Tests / Backend", status: "queued", steps: [] };
  const github = {
    rest: {
      actions: { listWorkflowRunsForRepo: "runs", listWorkflowRunArtifacts: "artifacts", listJobsForWorkflowRun: "jobs" },
      checks: { get: async () => ({ data: null }) },
    },
    async paginate(method) {
      if (method === "runs") return [run, { ...run, id: 12, repository: { id: 33 } }];
      if (method === "jobs") return [job, { ...job, id: 14, name: "AI Code Review / draft" },
        { ...job, id: 15, run_attempt: 1, name: "CodeQL / Results", status: "completed" },
        { ...job, id: 16, head_sha: "stale" }, { ...job, id: 17, run_attempt: 3 },
        null, { ...job, id: 18, steps: undefined }, { ...job, id: 19, steps: [null] }];
      throw Object.assign(new Error("private details"), { status: 403 });
    },
    async request() { throw Object.assign(new Error(), { status: 404 }); },
  };
  const data = await collect(github, target, pr, { REVIEWER: "lint-eastwood", GITHUB_RUN_ID: "11" });
  assert.equal(data.runs.length, 1);
  assert.equal(data.runs[0].artifacts.status, "denied");
  const jobs = data.runs[0].jobs;
  assert.deepEqual(jobs.map(j => [j.id, j.attempt, j.status]), [
    [13, 2, "queued"], [15, 1, "completed"], [18, 2, "queued"], [19, 2, "queued"],
  ]);
  assert.deepEqual(jobs.map(job => job.steps), [[], [], { status: "unavailable" }, { status: "unavailable" }]);
  const details = JSON.parse(fs.readFileSync(jobs[1].file, "utf8"));
  assert.equal(details.summary, "unverified");
  assert.equal(details.log.status, "denied");
  assert.equal(data.repository.rules.status, "unavailable");
  assert.doesNotMatch(JSON.stringify(data), /private details|draft/);
});

test("an evidence file write failure is visible to the runner", async t => {
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  process.chdir(temporaryDirectory(t));
  const { client, repo, pr: pull } = require("../../../agents/shared/tests/fixtures/review");
  const { github, context } = client();
  const paginate = github.paginate;
  github.paginate = async method => method === "jobs"
    ? [{ id: 1, name: "Tests / Backend", run_id: context.runId, run_attempt: 1, head_sha: pull.head.sha, status: "completed" }]
    : paginate(method);
  github.rest.checks.get = async () => ({ data: null });
  t.mock.method(global, "fetch", async () => new Response(null, { status: 403 }));
  t.mock.method(fs, "writeFileSync", () => { throw new Error("Disk full"); });
  await assert.rejects(collect(github, context.repo, { id: repo.id, name: repo.full_name, head: pull.head.sha },
    { GITHUB_RUN_ID: String(context.runId) }), /Disk full/);
});

test("only the deployment workflow supplies release artifact contents", async t => {
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  process.chdir(temporaryDirectory(t));
  const repo = { id: pr.id, full_name: pr.name };
  const runs = ["cd-deploy", "cd-record-deployment"].map((name, i) => ({
    id: 20 + i, path: ".github/workflows/" + name + ".yml", event: i ? "workflow_run" : "push",
    head_repository: repo, repository: repo, run_attempt: 1, head_sha: pr.head,
  }));
  const github = {
    rest: { actions: { listWorkflowRunsForRepo: "runs", listWorkflowRunArtifacts: "artifacts" } },
    async paginate(method) {
      return method === "runs" ? runs : [{ id: 31, name: "release", expired: true }];
    },
    async request() { throw Object.assign(new Error(), { status: 404 }); },
  };
  const data = await collect(github, target, pr, { REVIEWER: "lint-eastwood" });
  assert.deepEqual(data.runs.map(run => run.artifacts[0].status), ["expired", "inventory only"]);
});

test("a missing or malformed Gitleaks report cannot look like a clean scan", () => {
  for (const raw of ["", "not JSON", "{}", '{"status":"complete","count":1,"locations":[]}',
    '{"status":"complete","count":1,"locations":[{"path":"app.js","line":0,"rule":"test"}]}']) {
    assert.deepEqual(secretLocations(raw), { status: "unavailable" });
  }
  const empty = { status: "complete", count: 0, locations: [] };
  assert.deepEqual(secretLocations(JSON.stringify(empty)), empty);
});
