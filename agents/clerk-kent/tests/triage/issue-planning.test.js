"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { applyDefaults } = require("../../triage/scripts/issue-planning");

test("a manual lane, assignment and type survive triage", async () => {
  const ticket = { update: assert.fail };
  const current = { assignees: [{ login: "maintainer" }], type: { name: "Enhancement" } };
  await applyDefaults({ ticket, owner: "owner", plan: { type: "Bug" } }, current, "Todo");
});

test("a missing default has to be visible on the issue after the update", async () => {
  const current = { assignees: [{ login: "maintainer" }], status: { name: "Backlog" } };
  const ticket = {
    update: async changes => assert.deepEqual(changes, { type: "Bug" }),
    read: async () => current,
  };
  await assert.rejects(applyDefaults({ ticket, plan: { type: "Bug" } }, current, "Backlog"), /confirm issue defaults/);
});
