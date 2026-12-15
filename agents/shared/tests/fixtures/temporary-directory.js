"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function temporaryDirectory(t) {
  const parent = path.resolve(os.tmpdir());
  const directory = fs.mkdtempSync(path.join(parent, "agent-hub-test-"));
  t.after(() => {
    assert.equal(path.dirname(directory), parent);
    assert.ok(path.basename(directory).startsWith("agent-hub-test-"));
    fs.rmSync(directory, { recursive: true, force: true });
  });
  return directory;
}

module.exports = { temporaryDirectory };
