"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { temporaryDirectory } = require("../../../shared/tests/fixtures/temporary-directory");
const writeEvidence = require("../../review/scripts/context");

test("the scanner report is passed through intact and missing evidence stops the review", t => {
  const env = { EVIDENCE_PATH: path.join(temporaryDirectory(t), "security.json") };
  assert.throws(() => writeEvidence(() => {}, env), { code: "ENOENT" });
  const report = '{"approval_eligible":false}';
  fs.writeFileSync(env.EVIDENCE_PATH, report);
  let evidence = "";
  writeEvidence(chunk => { evidence += chunk; }, env);
  assert.equal(evidence, "=== SECURITY EVIDENCE ===\n" + report);
});
