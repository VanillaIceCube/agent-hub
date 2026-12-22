"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { collect, diagnostics, secretLocations } = require("../../actions/run-codex-review/review-evidence");
const { temporaryDirectory } = require("../../../agents/shared/tests/fixtures/temporary-directory");

const pr = { id: 123, name: "VanillaIceCube/notoli", number: 14, head: "e".repeat(40) };
const target = { owner: "VanillaIceCube", repo: "notoli" };

test("only recent, matching, explicitly scoped operational facts cross the boundary", () => {
  const now = Date.parse("2026-12-21T10:15:00Z");
  const record = { service: pr.name, environment: "production", head: pr.head, operation: "storage",
    observedAt: "2026-12-21T10:00:00Z", expires: "2026-12-21T10:30:00Z", windowMinutes: 20,
    values: { pendingMigrations: 2, schemaMatches: false } };
  const read = patch => diagnostics(JSON.stringify([{ ...record, ...patch }]), pr, now);
  assert.deepEqual(read({})[0].values, record.values);
  for (const patch of [{ service: "another" }, { head: "stale" }, { windowMinutes: 61 },
    { operation: "shell" }, { values: { backupAgeMinutes: "42" } }, { values: { email: "private" } },
    { expires: "2026-12-21T10:15:00Z" }, { observedAt: "2026-12-21T10:20:00Z" }]) {
    assert.deepEqual(read(patch), []);
  }
  assert.deepEqual(diagnostics("", pr), []);
});

test("keeps attempt and pending state, withholds reviewer jobs, and records unavailable evidence", async t => {
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  process.chdir(temporaryDirectory(t));
  const repo = { id: pr.id, full_name: pr.name };
  const run = { id: 11, path: ".github/workflows/ci-orchestrator.yml", event: "pull_request",
    head_repository: repo, repository: repo, run_attempt: 2, head_sha: pr.head };
  const job = { id: 13, run_id: 11, head_sha: pr.head, run_attempt: 2,
    name: "Tests / Backend", status: "queued", steps: [] };
  const github = {
    rest: { actions: { listWorkflowRunsForRepo: "runs", listWorkflowRunArtifacts: "artifacts", listJobsForWorkflowRun: "jobs" } },
    async paginate(method) {
      if (method === "runs") return [run, { ...run, id: 12, repository: { id: 33 } }];
      if (method === "jobs") return [job, { ...job, id: 14, name: "AI Code Review / draft" },
        { ...job, id: 15, run_attempt: 1, name: "CodeQL / Results", status: "completed" },
        { ...job, id: 16, head_sha: "stale" }, { ...job, id: 17, run_attempt: 3 }];
      throw Object.assign(new Error("private details"), { status: 403 });
    },
    async request() { throw Object.assign(new Error(), { status: 404 }); },
  };
  const data = await collect(github, target, pr, { REVIEWER: "lint-eastwood", GITHUB_RUN_ID: "11" });
  assert.equal(data.runs.length, 1);
  assert.equal(data.runs[0].artifacts.status, "denied");
  assert.deepEqual(data.runs[0].jobs.map(j => [j.id, j.attempt, j.status]), [[13, 2, "queued"], [15, 1, "completed"]]);
  assert.equal(data.repository.rules.status, "unavailable");
  assert.doesNotMatch(JSON.stringify(data), /private details|draft/);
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
