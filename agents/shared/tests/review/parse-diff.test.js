"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { addedLines } = require("../../review/scripts/parse-diff");

test("diff coordinates restart at each hunk and preserve content that resembles a file header", () => {
  const patch = "@@ -2 +5,2 @@\n-old\n+++counter\n+second\n\\ No newline at end of file\n@@ -10 +14 @@\n-final\n+new";
  assert.deepEqual([...addedLines(patch)], [5, 6, 14]);
});

test("only additions in valid hunks can receive a review comment", () => {
  assert.deepEqual([...addedLines("+++ file\r\n@@ -1,2 +4,2 @@\r\n same\r\n-old\r\n\\ No newline at end of file\r\n+new")], [5]);
  for (const patch of [undefined, "+outside", "@@ invalid @@\n+invalid", "@@ -1 +0,0 @@\n-removed"]) {
    assert.equal(addedLines(patch).size, 0);
  }
});
