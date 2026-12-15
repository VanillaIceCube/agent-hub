"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { alertRefsFromBody, markerFor, withLifecycleNote } = require("../../triage/scripts/alert-tickets");
const { issue } = require("../fixtures/alerts");

test("ticket identity ignores duplicate and reordered references but separates feeds", () => {
  const marker = refs => markerFor("vulnerability", refs, "notoli");
  const refs = ["dependabot:1", "dependabot:2"];
  assert.equal(marker(refs), marker([refs[1], refs[0], refs[1]]));
  assert.notEqual(marker(refs), markerFor("malware", refs, "notoli"));
});

test("source refs remain parseable and lifecycle notes are replaced idempotently", () => {
  const original = issue(10, ["dependabot:2", "dependabot:1"]).body;
  const first = withLifecycleNote(original, "_Closed once._", "fullstack-template");
  const second = withLifecycleNote(first, "_Closed with updated context._", "fullstack-template");

  assert.deepEqual(alertRefsFromBody(second), ["dependabot:1", "dependabot:2"]);
  assert.equal(second.match(/fullstacktemplate-security-alert-lifecycle/g)?.length, 1);
  assert.match(second, /Closed with updated context/);
  assert.doesNotMatch(second, /Closed once/);
});
