"use strict";

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const test = require("node:test");
const { temporaryDirectory } = require("../../../shared/tests/fixtures/temporary-directory");
const { prepareDiff } = require("../../../shared/review/scripts/diff");
const writeEvidence = require("../../review/scripts/context");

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
      const chunks = [];
      await writeEvidence(chunk => chunks.push(String(chunk)), {
        RUNNER_TEMP: cwd, BASE_SHA: base, HEAD_SHA: head, EXCLUDED_FILES: diff.excluded,
        SOURCE_DIFF_BYTES: String(diff.actualBytes), DEPENDABOT_PR: "true",
        DEPENDENCY_VULNERABILITY_RESULT: "success", DEPENDENCY_MALWARE_RESULT: "success",
        UPDATED_DEPENDENCIES_JSON: JSON.stringify([{
          packageEcosystem: "npm_and_yarn", dependencyName: "semver", prevVersion: "6.3.1", newVersion: "6.3.2",
        }]),
        ...overrides,
      });
      return chunks.join("");
    } finally {
      process.chdir(previous);
    }
  }
  return { review, head, locations };
}

const heading = "=== VERIFIED DEPENDABOT LOCKFILE UPDATE ===\n";
for (const pr of ["fullstack-template #505", "macromapper #624", "mera-mera-no-mi-chest #39"]) {
  test(`${pr} supplies the exact semver change and both scan results`, async t => {
    const { review, head, locations } = fixture(t, { v2: pr === "macromapper #624" });
    const text = await review();
    assert.deepEqual(JSON.parse(text.split(heading)[1]), {
      head, file: lockfile, vulnerability: "success", malware: "success",
      changes: locations.map(location => ({ location, from: "6.3.1", to: "6.3.2" })),
    });
    assert.doesNotMatch(text, /sha512-/);
  });
}

test("Dependabot source reviews include the current scan results without certifying the lockfile", async t => {
  const { review, head } = fixture(t, { source: true });
  const checks = "=== DEPENDABOT DEPENDENCY CHECKS ===\n";
  const text = await review();
  assert.match(text, /index\.js/);
  assert.doesNotMatch(text, /sha512-/);
  assert.ok(!text.includes(heading));
  assert.deepEqual(JSON.parse(text.split(checks)[1]), { head, vulnerability: "success", malware: "success" });

  const failed = await review({ DEPENDENCY_VULNERABILITY_RESULT: "", DEPENDENCY_MALWARE_RESULT: "failure" });
  assert.deepEqual(JSON.parse(failed.split(checks)[1]), { head, vulnerability: "missing", malware: "failure" });
  assert.ok(!(await review({ DEPENDABOT_PR: "false" })).includes(checks));
  assert.ok(!(await review({ DEPENDENCY_VULNERABILITY_RESULT: "", DEPENDENCY_MALWARE_RESULT: "" })).includes(checks));
});

test("missing evidence and unsuccessful scans block Dependabot lockfile review", async t => {
  const { review } = fixture(t);
  await assert.rejects(review({ UPDATED_DEPENDENCIES_JSON: "" }), /Missing Dependabot/);
  await assert.rejects(review({ DEPENDENCY_VULNERABILITY_RESULT: "" }), /Vulnerability: missing/);
  await assert.rejects(review({ DEPENDENCY_MALWARE_RESULT: "failure" }), /malware: failure/);
  await assert.rejects(review({ DEPENDENCY_MALWARE_RESULT: "skipped" }), /malware: skipped/);
  assert.ok(!(await review({ DEPENDABOT_PR: "false" })).includes(heading));
});

test("rejects undeclared dependencies", async t => {
  const { review } = fixture(t, { edit: lock => { lock.packages["node_modules/extra"] = { version: "1.0.0" }; } });
  await assert.rejects(review(), /Unexpected package/);
});

test("rejects inconsistent npm v2 mirrors", async t => {
  const { review } = fixture(t, { v2: true, edit: lock => { lock.dependencies.semver.version = "6.3.1"; } });
  await assert.rejects(review(), /complete set/);
});
