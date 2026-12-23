"use strict";

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { prepareOpenCodeWorkspace } = require("../../core/scripts/opencode-container");
const { reviewWorkspace } = require("../fixtures/review-workspace");

test("the disposable input contains both pinned snapshots and excludes checkout credentials and PR setup", t => {
  const index = reviewWorkspace(t, { "app.js": "changed\n", "opencode.json": "untrusted", "package.json": "invalid" });
  fs.writeFileSync(".env", "private");
  const directory = path.resolve("inputs");
  fs.mkdirSync(directory);
  prepareOpenCodeWorkspace(directory, "agent-hub", index.pr);
  const file = revision => execFileSync("tar", ["-xOf", path.join(directory, revision + ".tar"), "app.js"], { encoding: "utf8" });
  assert.equal(file("base"), "original\n");
  assert.equal(file("head"), "changed\n");
  assert.equal(fs.existsSync(path.join(directory, ".env")), false);
  assert.equal(fs.existsSync(path.join(directory, "opencode.json")), false);
  assert.equal(fs.existsSync(path.join(directory, "manifests/package.json")), false);
  assert.equal(fs.statSync(path.join(directory, "modules.tar")).size, 0);
});

test("triage includes only the caller revision and does not install caller dependencies", t => {
  const { pr } = reviewWorkspace(t, { "app.js": "snapshot", "package.json": "invalid" });
  const directory = path.resolve("triage");
  fs.mkdirSync(directory);
  prepareOpenCodeWorkspace(directory, "notoli", { head: pr.head });
  assert.deepEqual(fs.readdirSync(directory).sort(), ["head.tar", "opencode-session.js"]);
  const snapshot = execFileSync("tar", ["-xOf", path.join(directory, "head.tar"), "app.js"], { encoding: "utf8" });
  assert.equal(snapshot, "snapshot");
});
