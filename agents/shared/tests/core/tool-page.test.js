"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { page, pageSize } = require("../../core/scripts/tool-page");

test("a page ends at the limit and reports the next offset only for remaining text", () => {
  const full = "x".repeat(pageSize);
  assert.deepEqual(page(full, 0), { text: full, nextOffset: null });
  assert.deepEqual(page(full + "end", 0), { text: full, nextOffset: pageSize });
  assert.deepEqual(page(full + "end", pageSize), { text: "end", nextOffset: null });
  assert.deepEqual(page("before\0after", 0), { status: "binary" });
});
