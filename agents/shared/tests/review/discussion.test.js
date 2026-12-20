"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { clip, identity } = require("../../review/scripts/discussion");

test("App identity requires a matching bot account", async () => {
  const data = { login: "review[bot]", id: 21, type: "Bot" };
  const github = { rest: { users: { getByUsername: async () => ({ data }) } } };
  assert.deepEqual(await identity(github, "review"), { id: 21, login: data.login });
  data.type = "User";
  await assert.rejects(identity(github, "review"), /invalid/);
});

test("discussion removes common credentials and unsafe URL parameters within the byte limit", () => {
  const output = clip("ghp_abcdefgh user@example.com https://example.com/?token=x", 80);
  assert.doesNotMatch(output, /abcdefgh|user@|token=x/);
  assert.equal(clip("aé", 2), "a");
});
