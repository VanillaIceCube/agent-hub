"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { prepare } = require("../../review/scripts/reviewer");
const { client } = require("../../../shared/tests/fixtures/review");
const { temporaryDirectory } = require("../../../shared/tests/fixtures/temporary-directory");
const fs = require("node:fs");
const path = require("node:path");

test("missing CodeQL evidence blocks approval and raw checks stay out of the review", async t => {
  const root = temporaryDirectory(t);
  const evidence = {};
  const gates = { secret_scan_result: "success", dependency_vulnerability_result: "success",
    dependency_malware_result: "success", dependency_malware_report: "sensitive data" };
  const eligible = await prepare({ client: client(), gates, evidence, env: { RUNNER_TEMP: root },
    readEvidence: file => JSON.parse(fs.readFileSync(path.join(root, file))),
    filtered: () => "filtered" });
  assert.equal(eligible, false);
  assert.equal(evidence.security.reports.dependency_malware, "filtered");
  assert.equal(evidence.security.security_annotations, undefined);
});
