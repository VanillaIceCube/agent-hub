"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { linkedBothWays, linkIfMissing } = require("../../triage/scripts/links");

test("a blocker must appear in the opposite direction on the other issue", async () => {
  const page = id => ({ nodes: [{ id }], pageInfo: { hasNextPage: false } });
  const left = { id: "A", blockedBy: page("B") };
  const right = { id: "B", blocking: page("A") };
  const github = { graphql: assert.fail };
  assert.equal(await linkIfMissing(github, left, right, { kind: "blocked" }), false);
  right.blocking = page("C");
  assert.equal(await linkedBothWays(github, left, right, { kind: "blocked" }), false);
  assert.equal(await linkIfMissing(github, left, left), false);
});

test("a repeated cursor cannot authorize a relationship write", async () => {
  const page = { nodes: [], pageInfo: { hasNextPage: true, endCursor: "same" } };
  const github = { graphql: async query => {
    assert.match(query, /query RelatedIssues/);
    return { node: { state: "OPEN", relatesTo: page } };
  } };
  await assert.rejects(linkIfMissing(github, { id: "A" }, { id: "B" }), /Incomplete related issues/);
});

test("adding a blocker must be confirmed in fresh pages on both issues", async () => {
  const empty = { nodes: [], pageInfo: { hasNextPage: false } };
  const left = { id: "A", blockedBy: empty };
  const right = { id: "B", blocking: empty };
  const writes = [];
  const github = { graphql: async (query, args) => {
    if (query.includes("addBlockedBy")) {
      writes.push(args);
      return {};
    }
    const forward = args.id === "A";
    const field = forward ? "blockedBy" : "blocking";
    assert.ok(query.includes(`${field}(first:`));
    const nodes = forward ? [{ id: "B" }] : [];
    return { node: { state: "OPEN", [field]: { ...empty, nodes } } };
  } };
  await assert.rejects(linkIfMissing(github, left, right, { kind: "blocked" }), /Unverified dependency/);
  assert.deepEqual(writes, [{ first: "A", second: "B" }]);
});
