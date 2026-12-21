"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { changeBlocks } = require("../../review/scripts/parse-diff");

test("diff coordinates restart at each hunk and preserve content that resembles a file header", () => {
  const patch = "@@ -2 +5,2 @@\n-old\n+++counter\n+second\n\\ No newline at end of file\n@@ -10 +14 @@\n-final\n+new";
  const [first, second] = [...changeBlocks(patch)];
  assert.deepEqual(first.removed, [{ line: 2, text: "old" }]);
  assert.deepEqual(first.added, [{ line: 5, text: "++counter" }, { line: 6, text: "second" }]);
  assert.deepEqual(second.added, [{ line: 14, text: "new" }]);
});
