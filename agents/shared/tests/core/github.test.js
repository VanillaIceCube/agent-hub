"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { githubClient, request, TriageError } = require("../../core/scripts/github");

test("throttling stays retryable and rejection messages exclude credentials and upstream text", async t => {
  t.mock.method(global, "fetch", async () => new Response("private details", { status: 403, headers: { "retry-after": "30" } }));
  await assert.rejects(request("graphql", "private token"), error =>
    error instanceof TriageError && error.status === 429 && !error.message.includes("private"));
});

test("a missing repository is distinct from a rejected issue mutation", async t => {
  const github = githubClient("scoped");
  const errors = [
    { type: "NOT_FOUND", path: ["repository"] },
    { type: "FORBIDDEN", path: ["addBlockedBy"], message: "private details" },
  ];
  t.mock.method(global, "fetch", async () => Response.json({ errors: [errors.shift()] }));
  assert.deepEqual(await github.graphql("query ReadIssue", {}), { repository: null });
  await assert.rejects(github.graphql("mutation AddBlocker", {}), error =>
    error instanceof TriageError && error.status === 403 && !error.message.includes("private"));
});
