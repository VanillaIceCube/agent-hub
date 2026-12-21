"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { temporaryDirectory } = require("../../../shared/tests/fixtures/temporary-directory");
const { execFileSync } = require("node:child_process");
const writeEvidence = require("../../review/scripts/context");

test("code review context searches every dependency within the existing evidence limits", async t => {
  const root = temporaryDirectory(t);
  fs.writeFileSync(path.join(root, "app.js"), 'import "alpha";\nimport "omega";\n' +
    "oversized " + "x".repeat(31000) + " past-limit\n");
  fs.writeFileSync(path.join(root, "package-lock.json"), "alpha omega excluded-lockfile-content\n");
  fs.writeFileSync(path.join(root, "untracked.js"), "alpha omega excluded-untracked-content\n");
  fs.writeFileSync(path.join(root, "upstream"), "{}");
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  git("init", "-q");
  git("add", "app.js", "package-lock.json");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.test", "commit", "-qm", "fixture");
  const head = git("rev-parse", "HEAD").trim();
  async function run(names, type = "version-update:semver-major") {
    const previous = process.cwd();
    const chunks = [];
    try {
      process.chdir(root);
      await writeEvidence(chunk => chunks.push(Buffer.from(chunk)), {
        BASE_SHA: head, HEAD_SHA: head, EXCLUDED_FILES: "", RUNNER_TEMP: root,
        DEPENDABOT_UPDATE_TYPE: type, DEPENDABOT_DEPENDENCY_NAMES: names,
        UPSTREAM_EVIDENCE_PATH: "upstream", PR_BODY: "",
      });
    } finally {
      process.chdir(previous);
    }
    return Buffer.concat(chunks).toString("utf8");
  }

  assert.match(await run("omega"), /exact matches for omega ---\napp\.js:2:import "omega"/);
  const group = await run("alpha, , omega");
  assert.match(group, /exact matches for alpha ---\napp\.js:1:import "alpha"/);
  assert.match(group, /exact matches for omega ---\napp\.js:2:import "omega"/);
  assert.doesNotMatch(group, /excluded-lockfile-content|excluded-untracked-content/);
  assert.doesNotMatch(await run(" , "), /exact matches for|no exact tracked-text matches/);
  assert.doesNotMatch(await run("omega", "version-update:semver-minor"), /DEPENDABOT MAJOR UPGRADE EVIDENCE/);
  const bounded = await run("oversized");
  assert.match(bounded, /\[truncated: dependency-usage evidence was \d+ bytes\]/);
  assert.doesNotMatch(bounded, /past-limit/);
});
