"use strict";

const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { temporaryDirectory } = require("../../../agents/shared/tests/fixtures/temporary-directory");
const YAML = require("yaml");

const github = path.resolve(__dirname, "../..");
const action = path.join(github, "actions/select-review-revision");
const script = path.join(action, "select-review-revision.js");

test("all reviewers select their trusted revision before collecting evidence or using secrets", () => {
  const [select] = YAML.parse(fs.readFileSync(path.join(action, "action.yml"), "utf8")).runs.steps;
  assert.equal(select.run, 'node "$GITHUB_ACTION_PATH/select-review-revision.js"');
  assert.equal(select.env.WORKFLOW_REVISION, "${{ inputs.revision }}");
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
    assert.equal(steps[1].uses, "./.github/actions/select-review-revision");
    assert.deepEqual(steps[1].with, { revision: "${{ job.workflow_sha }}" });
    assert.equal(steps[2].uses, "./.github/actions/get-pr-diff");
  }
});

test("revision selection accepts a previous main commit and rejects an unmerged commit", t => {
  const cwd = temporaryDirectory(t);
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

  for (const [invalid, message] of [
    [proposed, /outside AgentHub main history/],
    ["main", /full commit SHA/],
    ["", /full commit SHA/],
  ]) {
    const result = select(invalid);
    assert.equal(result.status, 1);
    assert.match(result.stderr, message);
    assert.equal(git("rev-parse", "HEAD"), latest);
  }
  const result = select(original);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(git("rev-parse", "HEAD"), original);
  assert.equal(git("branch", "--show-current"), "");
});
