"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { temporaryDirectory } = require("../../../agents/shared/tests/fixtures/temporary-directory");
const { compileAgent } = require("../../scripts/compile-agents");

test("the compiled workflows run without looking up Markdown in the caller", () => {
  for (const kind of ["review", "triage"]) {
    const lock = fs.readFileSync(path.join(__dirname, "../../workflows", "agent-" + kind + ".lock.yml"), "utf8");
    assert.doesNotMatch(lock, /check_workflow_timestamp_api|\{\{#runtime-import/);
  }
});

function layout(t) {
  const root = temporaryDirectory(t);
  const emitted = path.join(root, "agents/shared/review/agent-review.lock.yml");
  const workflow = path.join(root, ".github/workflows/agent-review.lock.yml");
  for (const file of [workflow, emitted]) fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(workflow, "previous lock");
  return { root, emitted, workflow };
}

const generated = '# gh-aw-metadata: {"compiler_version":"v1.4.8","strict":true,"agent_id":"codex"}\n' +
  "jobs: {agent: {}, detection: {}}\n";

test("the compiler sees the previous lock and only the executable YAML stays under workflows", t => {
  const { root, emitted, workflow } = layout(t);
  compileAgent(root, "review", source => {
    assert.equal(source, "agents/shared/review/agent-review.md");
    assert.equal(fs.readFileSync(emitted, "utf8"), "previous lock");
    fs.writeFileSync(emitted, generated);
  });
  assert.equal(fs.readFileSync(workflow, "utf8"), generated);
  assert.equal(fs.existsSync(emitted), false);
});

test("a failed, partial or runtime-dependent build cannot replace the executable lock", t => {
  const { root, emitted, workflow } = layout(t);
  for (const compile of [
    () => { throw new Error("compiler failed"); },
    () => fs.writeFileSync(emitted, generated.split("\n")[0]),
    () => fs.writeFileSync(emitted, generated + "# {{#runtime-import ./review-tools.md}}"),
    () => fs.writeFileSync(emitted, generated.replace("v1.4.8", "v1.4.9")),
  ]) {
    assert.throws(() => compileAgent(root, "review", compile));
    assert.equal(fs.readFileSync(workflow, "utf8"), "previous lock");
    assert.equal(fs.existsSync(emitted), false);
  }
  fs.writeFileSync(emitted, "unrelated file");
  assert.throws(() => compileAgent(root, "review", assert.fail), { code: "EEXIST" });
  assert.equal(fs.readFileSync(emitted, "utf8"), "unrelated file");
});
