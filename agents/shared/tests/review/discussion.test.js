"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { identity } = require("../../review/scripts/discussion");

test("App identity requires a matching bot account", async () => {
  const data = { login: "review[bot]", id: 21, type: "Bot" };
  const github = { rest: { users: { getByUsername: async () => ({ data }) } } };
  assert.deepEqual(await identity(github, "review"), { id: 21, login: data.login });
  await assert.rejects(identity(github, ""), /App identity unavailable/);
  data.type = "User";
  await assert.rejects(identity(github, "review"), /invalid/);
});
