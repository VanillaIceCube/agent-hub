"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const { RunContext } = require("@openai/agents");
const { reviewWorkspace } = require("../fixtures/review-workspace");
const { evidenceTool } = require("../../core/tools/evidence");

test("only indexed evidence is accessible even with missing jobs, runs or artifacts", async t => {
  const index = reviewWorkspace(t);
  const invoke = args => evidenceTool(index).invoke(new RunContext({}), JSON.stringify(args));
  const security = await invoke({ file: "evidence.json", section: "security", offset: 0 });
  assert.deepEqual(JSON.parse(security.text), index.security);
  fs.writeFileSync("evidence/security.json", "x".repeat(13000));
  const first = await invoke({ section: null, file: index.security.file, offset: 0 });
  const next = await invoke({ section: null, file: index.security.file, offset: first.nextOffset });
  assert.equal(first.text.length + next.text.length, 13000);
  assert.equal(next.nextOffset, null);
  assert.match((await invoke({ section: null, file: "evidence/artifact-44.json", offset: 0 })).text, /passed/);
  for (const file of ["../evidence.json", "review.md", "evidence/job-42.json", "subject/config"]) {
    assert.equal((await invoke({ section: null, file, offset: 0 })).status, "not indexed");
  }
  index.runs = { status: "unavailable" };
  assert.equal((await invoke({ section: null, file: "evidence/artifact-44.json", offset: 0 })).status, "not indexed");
});
