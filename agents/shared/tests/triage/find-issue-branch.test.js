"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { TriageError } = require("../../core/scripts/github");
const { bestBranch } = require("../../triage/scripts/find-issue-branch");

const macro = "vanillaicecube/macromapper";
const issue = { id: "fixture", number: 9, repository: { nameWithOwner: macro, visibility: "PUBLIC" } };

test("branch discovery skips private issues and unrelated repositories before requesting any data", async () => {
  for (const repository of [{ nameWithOwner: macro, visibility: "PRIVATE" }, { nameWithOwner: "other/app", visibility: "PUBLIC" }]) {
    assert.equal(await bestBranch({ ...issue, repository }, {}), null);
  }
});

test("restricted GraphQL access falls back only to same-repo public PRs", async t => {
  const reader = {
    graphql: async () => { throw new TriageError("Denied", 403); },
    rest: async () => [macro, "other/project"].map(repo => ({
      event: "cross-referenced",
      source: { issue: { repository_url: `https://api.github.com/repos/${repo}`, pull_request: {}, number: 11 } },
    })),
  };
  const calls = [];
  t.mock.method(global, "fetch", async (url, options) => {
    assert.equal(options.headers.Authorization, undefined);
    calls.push(url);
    const repo = { full_name: macro, visibility: "public" };
    return Response.json(url.endsWith("/11")
      ? { head: { ref: "9-change", repo }, base: { repo }, body: "Refs #9" }
      : { name: "9-change" });
  });
  assert.equal(await bestBranch(issue, reader), "9-change");
  assert.deepEqual(calls, [`https://api.github.com/repos/${macro}/pulls/11`, `https://api.github.com/repos/${macro}/branches/9-change`]);
});
