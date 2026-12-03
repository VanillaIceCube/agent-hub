"use strict";

const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const YAML = require("yaml");

const github = path.resolve(__dirname, "../..");
const script = path.join(github, "scripts/select-review-revision.js");

test("all reviewers select their trusted revision before collecting evidence or using secrets", () => {
  for (const persona of ["build", "code", "security"]) {
    const file = path.join(github, "workflows", `review-${persona}.yml`);
    const { steps } = YAML.parse(fs.readFileSync(file, "utf8")).jobs.review;
    const checkouts = steps.filter(step => step.uses?.startsWith("actions/checkout@"));
    assert.deepEqual(checkouts, [steps[0]]);
    assert.deepEqual(steps[0].with, {
      repository: "VanillaIceCube/agent-hub",
      ref: "refs/heads/main",
      "fetch-depth": 0,
      "persist-credentials": false,
    });
    assert.equal(steps[1].run, "node .github/scripts/select-review-revision.js");
    assert.deepEqual(steps[1].env, { WORKFLOW_REVISION: "${{ job.workflow_sha }}" });
    assert.equal(steps[2].uses, "./.github/actions/get-pr-diff");
  }
});

test("revision selection accepts a previous main commit and rejects an unmerged commit", t => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "review-revision-"));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  const commit = message => {
    git("-c", "user.name=Test", "-c", "user.email=test@example.org",
      "commit", "--no-gpg-sign", "--allow-empty", "-qm", message);
    return git("rev-parse", "HEAD");
  };
  const select = revision => spawnSync(process.execPath, [script], {
    cwd, encoding: "utf8", env: { ...process.env, WORKFLOW_REVISION: revision },
  });

  git("init", "-q", "-b", "main");
  const original = commit("Workflow scheduled");
  git("switch", "-qc", "proposed");
  const proposed = commit("Unmerged change");
  git("switch", "-q", "main");
  const latest = commit("Main advanced");

  for (const invalid of [proposed, "main", ""]) {
    assert.notEqual(select(invalid).status, 0);
    assert.equal(git("rev-parse", "HEAD"), latest);
  }
  const result = select(original);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(git("rev-parse", "HEAD"), original);
  assert.equal(git("branch", "--show-current"), "");
});
