"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { temporaryDirectory } = require("../fixtures/temporary-directory");
const { saveEvidence } = require("../../review/scripts/save-evidence");

test("role evidence stays in the runner temporary directory", t => {
  const root = temporaryDirectory(t);
  saveEvidence({ RUNNER_TEMP: root }, "test.json", { head: "test" });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, "test.json"))), { head: "test" });
});
