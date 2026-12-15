"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { allowed, fromClerk, openIssue } = require("../../triage/scripts/issue-access");

test("Clerk Kent accepts the REST bot login and GraphQL app slug, never a contributor lookalike", () => {
  const login = "clerk-kent-bookkeeper";
  assert.ok(fromClerk({ user: { login: login + "[bot]" } }));
  assert.ok(fromClerk({ author: { login } }));
  assert.equal(fromClerk({ user: { login } }), false);
  assert.equal(fromClerk({ user: null, author: { login } }), false);
  assert.equal(allowed.length, 6);
  assert.ok(allowed.every(repo => repo.startsWith("vanillaicecube/")));
});

test("closed, protected or malformed issues do not become open work", () => {
  assert.equal(openIssue({ state: "closed", labels: [] }), false);
  assert.equal(openIssue({ state: "open", labels: [{ name: "Codex" }] }), false);
  assert.throws(() => openIssue({ state: "open" }), /Invalid issue/);
});
