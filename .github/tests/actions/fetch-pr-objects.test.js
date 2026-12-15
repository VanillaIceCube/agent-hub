"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const YAML = require("yaml");
const { temporaryDirectory } = require("../../../agents/shared/tests/fixtures/temporary-directory");
const { spawnSync } = require("node:child_process");

test("the fetch step rejects symbolic revisions before creating a Git repository or using the token", t => {
  const cwd = temporaryDirectory(t);
  const dir = path.join(__dirname, "../../actions/get-pr-diff");
  const action = YAML.parse(fs.readFileSync(path.join(dir, "action.yml"), "utf8"));
  const fetch = action.runs.steps.find(step => step.env?.READ_TOKEN);
  assert.equal(fetch.run.trim(), 'node "$GITHUB_ACTION_PATH/fetch-pr-objects.js"');
  for (const invalid of ["BASE_SHA", "HEAD_SHA"]) {
    const result = spawnSync(process.execPath, [path.join(dir, "fetch-pr-objects.js")], {
      cwd, encoding: "utf8", env: {
        ...process.env, GITHUB_WORKSPACE: cwd, READ_TOKEN: "fixture-credential",
        BASE_SHA: "a".repeat(40), HEAD_SHA: "b".repeat(40), [invalid]: "main",
      },
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Expected full base and head/);
    assert.equal(result.stdout, "");
    assert.ok(!fs.existsSync(path.join(cwd, "subject")));
  }
});
