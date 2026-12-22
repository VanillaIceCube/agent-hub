"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const { RunContext } = require("@openai/agents");
const { reviewWorkspace } = require("../fixtures/review-workspace");
const { gitTools } = require("../../core/tools/git");

test("Git tools use the selected bare revision, literal paths and filtered output", async t => {
  const index = reviewWorkspace(t);
  fs.cpSync("subject", "siblings/agent-hub", { recursive: true });
  index.siblings["agent-hub"] = index.pr.base;
  const reads = new Set();
  const tools = gitTools(index, reads);
  const invoke = (name, args) => tools.find(tool => tool.name === name).invoke(new RunContext({}), JSON.stringify(args));
  const input = { path: "app.js", revision: "head", offset: 0 };
  assert.equal((await invoke("read_file", input)).text, "original\nadded\n[redacted]\n");
  for (const revision of ["base", "agent-hub"]) {
    assert.equal((await invoke("read_file", { ...input, revision })).text, "original\n");
  }
  assert.equal((await invoke("list_files", { ...input, path: null })).text, "app.js\n");
  assert.match((await invoke("git_blame", input)).text, /added/);
  assert.match((await invoke("git_history", input)).text, /fixture/);
  assert.match((await invoke("search_code", { ...input, text: "added" })).text, /app.js:2:added/);
  assert.equal((await invoke("search_code", { ...input, text: ".*" })).text, "");
  assert.match(await invoke("read_file", { ...input, path: "../review.md" }), /failed/);
  assert.match(await invoke("read_file", { ...input, revision: "HEAD" }), /failed/);
  await invoke("get_diff", { view: "files", offset: 0, path: null });
  await invoke("get_diff", { view: "patch", offset: 0, path: "*" });
  assert.equal(reads.size, 0);
});
