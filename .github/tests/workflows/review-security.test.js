"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const YAML = require("yaml");
const { temporaryDirectory } = require("../../../agents/shared/tests/fixtures/temporary-directory");

test("security review requires all three evidence files before the request can run", (t) => {
  const root = temporaryDirectory(t);
  const script = path.resolve(__dirname, "../../actions/write-review-context/write-review-context.js");
  const env = { ...process.env, CONTEXT_PATH: "security-review-context.txt", EVIDENCE_PATH: "security", PRIOR_REVIEWS_PATH: "prior", DIFF_PATH: "diff" };
  const inputs = ["security", "prior", "diff"];
  for (const name of inputs) fs.writeFileSync(path.join(root, name), name + " fixture\n");
  const assemble = () => spawnSync(process.execPath, [script], { cwd: root, env, encoding: "utf8" });
  assert.equal(assemble().status, 0);
  const context = fs.readFileSync(path.join(root, "security-review-context.txt"), "utf8");
  for (const name of inputs) {
    assert.ok(context.includes(name + " fixture"));
    fs.unlinkSync(path.join(root, name));
    assert.notEqual(assemble().status, 0, "missing " + name);
    fs.writeFileSync(path.join(root, name), name + " fixture\n");
  }
});

test("all declared CodeQL scope inputs reach the security evidence collector", () => {
  const workflow = YAML.parse(fs.readFileSync(path.join(__dirname, "../../workflows/review-security.yml"), "utf8"));
  const collector = workflow.jobs.review.steps.find(step => step.id === "security-evidence");
  assert.match(collector.with.script, /get-security-evidence\.js/);
  for (const language of ["status", "python", "javascript", "actions"]) {
    const input = "codeql_scope_" + language;
    assert.equal(workflow.on.workflow_call.inputs[input].type, "string");
    assert.equal(collector.env[input.toUpperCase()], "${{ inputs." + input + " || 'unknown' }}");
  }
});
