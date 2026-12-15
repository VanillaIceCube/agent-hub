"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { attachIfMissing } = require("../../triage/scripts/parents");

test("an existing parent is never replaced, even if it changed after discovery", async () => {
  const github = { graphql: assert.fail };
  const child = { id: "child", parent: { id: "manual" } };
  assert.equal(await attachIfMissing(github, "child", "child"), false);
  assert.equal(await attachIfMissing(github, "manual", "child", () => child), true);
  assert.equal(await attachIfMissing(github, "other", "child", () => child), false);
  assert.equal(await attachIfMissing(github, "other", "child", () => null), false);
  assert.equal(await attachIfMissing(github, "other", "child", () => ({ id: "replacement" })), false);
});

test("a parent write must be visible on the same child before it is reported as attached", async () => {
  for (const saved of [null, { id: "other" }, { id: "parent" }]) {
    let writes = 0;
    const github = { graphql: async (query, args) => {
      if (query.includes("addSubIssue")) {
        assert.deepEqual(args, { parent: "parent", child: "child" });
        writes++;
        return {};
      }
      assert.equal(args.id, "child");
      return { node: { id: args.id, parent: writes ? saved : null } };
    } };
    const result = attachIfMissing(github, "parent", "child");
    if (saved?.id === "parent") assert.equal(await result, true);
    else await assert.rejects(result, /confirm the parent link/);
    assert.equal(writes, 1);
  }
});
