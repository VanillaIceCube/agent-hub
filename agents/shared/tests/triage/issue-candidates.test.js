"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { allowed } = require("../../triage/scripts/issue-reader");
const { explicitLinks, search } = require("../../triage/scripts/issue-candidates");

test("only the owner's explicit references outside examples become relationship evidence", () => {
  const issue = {
    repository: { nameWithOwner: "Owner/Repo" }, author: { login: "owner" },
    body: "Related to Owner/Other#5\n> Blocks Owner/Example#1\n~~~\nDepends on Owner/Example#2\n~~~",
  };
  assert.deepEqual(explicitLinks(issue), [{ kind: "peer", target: { repo: "owner/other", number: 5 } }]);
  assert.deepEqual(explicitLinks({ ...issue, author: { login: "other" } }), []);
});

test("search excludes the source and candidates that lose visibility during lookup", async () => {
  const [macro, template] = allowed;
  const issue = { number: 10, title: "Broken sidebar", state: "open", labels: [], node_id: "source",
    repository_url: "https://api.github.com/repos/" + macro };
  const visible = { ...issue, number: 9, node_id: "public", repository_url: "https://api.github.com/repos/" + template };
  const restricted = { ...visible, node_id: "private", number: 12 };
  const reader = {
    rest: async () => ({ items: [issue, visible, restricted] }),
    graphql: async (_, { ids }) => {
      assert.deepEqual(ids, ["public", "private"]);
      return { nodes: [visible, restricted].map(item => ({
        ...item, state: "OPEN", labels: { nodes: [], pageInfo: { hasNextPage: false } }, subIssues: { nodes: [] },
        repository: { nameWithOwner: template, visibility: item === visible ? "PUBLIC" : "PRIVATE" },
      })) };
    },
  };
  const results = await search(reader, { repo: macro, number: issue.number }, issue);
  assert.deepEqual(results.map(item => item.number), [visible.number]);
});
