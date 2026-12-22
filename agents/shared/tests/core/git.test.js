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

test("workflow permissions stay visible while credential changes retain only diff markers", async t => {
  const index = reviewWorkspace(t, { "app.js": "original\n", "review.yml": [
    "  id-token: write", "  persist-credentials: false", "  token: sensitive",
    "  id-token: read", "  persist-credentials: true",
    "  id-token: sensitive", "  persist-credentials: true # sensitive", "  password: sensitive",
  ].join("\n") });
  const tools = gitTools(index);
  for (const [name, args] of [["get_diff", { view: "patch" }], ["read_file", { revision: "head" }]]) {
    const { text } = await tools.find(tool => tool.name === name).invoke(new RunContext({}),
      JSON.stringify({ ...args, path: "review.yml", offset: 0 }));
    assert.match(text, /id-token: write/);
    assert.match(text, /persist-credentials: false/);
    assert.match(text, /id-token: read/);
    assert.match(text, /persist-credentials: true/);
    assert.doesNotMatch(text, /sensitive/);
    if (name === "get_diff") assert.match(text, /^\+\[redacted\]$/m);
  }
});

test("coverage requires contiguous pages for the whole patch or each changed file", async t => {
  const index = reviewWorkspace(t, { "app.js": "a".repeat(26000), "other.js": "other\n" });
  for (const path of [null, "app.js"]) {
    const reads = new Set();
    const diff = gitTools(index, reads).find(tool => tool.name === "get_diff");
    const read = (path, offset) => diff.invoke(new RunContext({}), JSON.stringify({ path, offset, view: "patch" }));
    const first = await read(path, 0);
    const second = await read(path, first.nextOffset);
    const skipped = await read(path, second.nextOffset + 1);
    assert.equal(skipped.resumeOffset, second.nextOffset);
    assert.equal(reads.has("completePatch"), false);
    assert.equal((await read(path, second.nextOffset)).nextOffset, null);
    if (path) {
      assert.equal(reads.has("completePatch"), false);
      await read("other.js", 0);
    }
    assert.equal(reads.has("completePatch"), true);
  }
});
