"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { fromClerk } = require("../../triage/scripts/issue-access");

test("Clerk Kent accepts the REST bot login and GraphQL app slug, never a contributor lookalike", () => {
  const login = "clerk-kent-bookkeeper";
  assert.ok(fromClerk({ user: { login: login + "[bot]" } }));
  assert.ok(fromClerk({ author: { login } }));
  assert.equal(fromClerk({ user: { login } }), false);
  assert.equal(fromClerk({ user: null, author: { login } }), false);
});
