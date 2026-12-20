"use strict";

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const test = require("node:test");
const { temporaryDirectory } = require("../../../shared/tests/fixtures/temporary-directory");
const { prepareDiff } = require("../../../shared/review/scripts/diff");
const getLockfileEvidence = require("../../review/scripts/get-lockfile-evidence");

const lockfile = "frontend/package-lock.json";
const nested = ["core", "helper-compilation-targets"].map(name => `node_modules/@babel/${name}/node_modules/semver`);

function fixture(t, { v2 = false, source = false, edit } = {}) {
  const cwd = temporaryDirectory(t);
  const previous = process.cwd();

  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  git("init", "-q");
  fs.mkdirSync(cwd + "/frontend");
  const locations = v2 ? ["node_modules/semver"] : nested;
  function tree(version) {
    const packages = { "": { name: "fixture" } };
    for (const location of locations) {
      packages[location] = {
        version, resolved: `https://registry.npmjs.org/semver/-/semver-${version}.tgz`,
        integrity: "sha512-" + version, dev: true,
      };
    }
    const lock = { lockfileVersion: v2 ? 2 : 3, packages };
    if (v2) lock.dependencies = { semver: { ...packages["node_modules/semver"] } };
    if (version === "6.3.2") {
      edit?.(lock);
      if (source) fs.writeFileSync(cwd + "/index.js", "changed");
    }
    fs.writeFileSync(cwd + "/" + lockfile, JSON.stringify(lock));
    git("add", ".");
    return git("write-tree");
  }
  const base = tree("6.3.1");
  const head = tree("6.3.2");
  async function review(overrides = {}) {
    process.chdir(cwd);
    try {
      const diff = await prepareDiff({ refs: [base, head], omitLockfile: true, maxBytes: 2000000, tempDir: cwd });
      return getLockfileEvidence({
        RUNNER_TEMP: cwd, BASE_SHA: base, HEAD_SHA: head, EXCLUDED_FILES: diff.excluded,
        SOURCE_DIFF_BYTES: String(diff.actualBytes), DEPENDABOT_PR: "true",
        DEPENDENCY_VULNERABILITY_RESULT: "success", DEPENDENCY_MALWARE_RESULT: "success",
        UPDATED_DEPENDENCIES_JSON: JSON.stringify([{
          packageEcosystem: "npm_and_yarn", dependencyName: "semver", prevVersion: "6.3.1", newVersion: "6.3.2",
        }]),
        ...overrides,
      });
    } finally {
      process.chdir(previous);
    }
  }
  return { review, head, locations };
}

for (const v2 of [true, false]) {
  test("verified npm lockfile transitions with v2 mirrors " + v2, async t => {
    const { review, head, locations } = fixture(t, { v2 });
    const result = await review();
    assert.deepEqual(result, {
      head, file: lockfile, vulnerability: "success", malware: "success",
      changes: locations.map(location => ({ location, from: "6.3.1", to: "6.3.2" })),
    });
    assert.doesNotMatch(JSON.stringify(result), /sha512-/);
  });
}

test("missing evidence and unsuccessful scans block Dependabot lockfile review", async t => {
  const { review } = fixture(t);
  await assert.rejects(review({ UPDATED_DEPENDENCIES_JSON: "" }), /Missing Dependabot/);
  await assert.rejects(review({ DEPENDENCY_VULNERABILITY_RESULT: "" }), /Vulnerability: missing/);
  await assert.rejects(review({ DEPENDENCY_MALWARE_RESULT: "failure" }), /malware: failure/);
  await assert.rejects(review({ DEPENDENCY_MALWARE_RESULT: "skipped" }), /malware: skipped/);
});

test("rejects undeclared dependencies", async t => {
  const { review } = fixture(t, { edit: lock => { lock.packages["node_modules/extra"] = { version: "1.0.0" }; } });
  await assert.rejects(review(), /Unexpected package/);
});

test("rejects inconsistent npm v2 mirrors", async t => {
  const { review } = fixture(t, { v2: true, edit: lock => { lock.dependencies.semver.version = "6.3.1"; } });
  await assert.rejects(review(), /complete set/);
});
