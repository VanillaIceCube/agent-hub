"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { commentMarkerPrefix, protectedLabel, repositories, sharedOwners } = require("../../core/scripts/judeverse");

test("all repositories retain their distinct historical comment prefixes", () => {
  assert.equal(new Set(repositories.map(commentMarkerPrefix)).size, repositories.length);
  assert.equal(commentMarkerPrefix("FullStack-Template"), "fullstacktemplate");
  assert.equal(commentMarkerPrefix("Agent-Hub"), "agent-hub");
  assert.ok(sharedOwners.every(repo => repositories.includes(repo)));
});

test("routing labels are protected regardless of capitalization", () => {
  for (const name of ["CodeX", "JULES"]) assert.ok(protectedLabel({ name }));
  assert.equal(protectedLabel({ name: "codex-request" }), false);
});
