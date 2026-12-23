"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const YAML = require("yaml");
const { callerSnapshot } = require("../../actions/setup-opencode/setup-opencode");

function steps(name) {
  const file = path.resolve(__dirname, "../../actions", name, "action.yml");
  return YAML.parse(fs.readFileSync(file, "utf8")).runs.steps;
}

test("reviews and both triage actions install the same verified CLI before model credentials are passed", () => {
  const [node, install, verify] = steps("setup-opencode");
  assert.equal(node.with["node-version-file"], "package.json");
  assert.equal(node.with["package-manager-cache"], false);
  assert.equal(install.run, "npm ci --omit=dev --ignore-scripts --no-audit --no-fund");
  assert.equal(verify.run, 'node "$GITHUB_ACTION_PATH/setup-opencode.js"');
  for (const action of ["run-ai-review", "triage-issues", "group-security-alerts"]) {
    const [setup] = steps(action);
    assert.equal(setup.uses, "./.github/actions/setup-opencode");
    assert.deepEqual(setup.with, { task: action === "run-ai-review" ? "review" : "triage" });
    assert.equal(setup.env, undefined);
  }
});

test("triage archives only the caller's immutable GitHub event revision", () => {
  const head = "a".repeat(40);
  const env = { GITHUB_REPOSITORY: "VanillaIceCube/notoli", GITHUB_SHA: head };
  assert.deepEqual(callerSnapshot(env), { repo: "notoli", head });
  assert.throws(() => callerSnapshot({ ...env, GITHUB_SHA: "main" }), /Invalid triage snapshot/);
  assert.throws(() => callerSnapshot({ ...env, GITHUB_REPOSITORY: "other/notoli" }), /Invalid triage snapshot/);
});
