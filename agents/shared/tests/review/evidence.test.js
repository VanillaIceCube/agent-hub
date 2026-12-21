"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { temporaryDirectory } = require("../fixtures/temporary-directory");
const { saveEvidence } = require("../../review/scripts/evidence");

test("collectors store structured evidence in the runner directory", t => {
  const dir = temporaryDirectory(t);
  saveEvidence({ RUNNER_TEMP: dir }, "report.json", { head: "current" });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "report.json"))), { head: "current" });
});
