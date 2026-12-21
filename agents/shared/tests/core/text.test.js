"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { clip, sentence } = require("../../core/scripts/text");

test("review and issue text must be bounded and safe to publish", () => {
  assert.ok(sentence("Confirm the failing check.\nThen retry."));
  for (const value of [" ", "x".repeat(2001), "<!-- hidden -->", "ghp_abcdefgh", "a\0b", null]) {
    assert.equal(sentence(value), false);
  }
});

test("clipping removes common credentials and unsafe URL parameters within the byte limit", () => {
  const output = clip("ghp_abcdefgh user@example.com https://example.com/?token=x", 80);
  assert.doesNotMatch(output, /abcdefgh|user@|token=x/);
  assert.equal(clip("aé", 2), "a");
});
