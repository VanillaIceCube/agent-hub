"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { issueAt, issueDefaults, issueKey, issuePath, issueRef, restoreBacklog } = require("../../triage/scripts/issues");

test("restoring a fresh assignment requires the same unedited open issue", async () => {
  const original = { node_id: "ticket", state: "open", status: { name: "Todo", category: "planned" }, updated_at: "first" };
  const writes = [];
  let current;
  const ticket = issueAt({
    rest: async (path, body, method) => {
      assert.equal(path, "repos/owner/app/issues/7");
      if (method === "PATCH") writes.push(body);
      return current;
    },
  }, { repo: "owner/app", number: 7 });
  for (const change of [{ updated_at: "edited" }, { node_id: "another" }, { state: "closed" }]) {
    current = { ...original, ...change };
    await restoreBacklog(original, ticket);
  }
  assert.deepEqual(writes, []);
  current = original;
  await restoreBacklog(original, ticket);
  assert.deepEqual(writes, [{ status: "Backlog" }]);
});

test("issue references normalize repository casing and keep the ticket number", () => {
  const ref = issueRef({ repository: { nameWithOwner: "Owner/Repo" }, number: 12 });
  assert.equal(issueKey(ref), "owner/repo#12");
  assert.equal(issuePath(ref), "repos/owner/repo/issues/12");
});

test("only authorized defaults fill blanks on an existing issue", () => {
  const defaults = { type: "Bug", owner: "owner", lane: "Backlog" };
  assert.deepEqual(issueDefaults(defaults), { type: "Bug", assignees: ["owner"], status: "Backlog" });
  const backlog = { type: { name: "Bug" }, status: { name: "Backlog" }, assignees: [] };
  assert.deepEqual(issueDefaults(defaults, backlog), { assignees: ["owner"], status: "Backlog" });
  assert.deepEqual(issueDefaults(defaults, { ...backlog, assignees: [{ login: "owner" }] }), {});
  assert.deepEqual(issueDefaults({ ...defaults, lane: "Todo" }, backlog), { assignees: ["owner"] });
  const manual = { type: { name: "Chore" }, assignees: [{ login: "other" }], status: { name: "Todo" } };
  assert.deepEqual(issueDefaults(defaults, manual), {});
  assert.deepEqual(issueDefaults({ type: "Bug" }, { assignees: [] }), { type: "Bug" });
  assert.deepEqual(issueDefaults({ ...defaults, lane: "Todo" }, { type: "Bug" }), { assignees: ["owner"] });
});
