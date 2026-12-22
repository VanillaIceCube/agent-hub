"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { allowed, openIssue, readIssueEvidence, findComment } = require("../../triage/scripts/issue-reader");

test("issue reads stay within JudeVerse and verify the returned repository and issue", async () => {
  assert.equal(allowed.length, 6);
  assert.ok(allowed.every(repo => repo.startsWith("vanillaicecube/")));
  const target = { repo: allowed[0], number: 2 };
  const issue = { number: 2, state: "OPEN", repository: { visibility: "PUBLIC", nameWithOwner: target.repo },
    labels: { nodes: [], pageInfo: { hasNextPage: false } } };
  const github = { graphql: async () => ({ repository: { issue } }) };
  assert.equal(await readIssueEvidence({}, { repo: "other/app", number: 2 }), null);
  assert.equal(await readIssueEvidence(github, target), issue);
  assert.equal(await readIssueEvidence(github, { ...target, number: 3 }), null);
  issue.duplicateOf = { number: 1 };
  assert.equal(await readIssueEvidence(github, target), null);
  assert.equal(await readIssueEvidence(github, target, { followDuplicates: true }), issue);
  issue.repository.visibility = "PRIVATE";
  assert.equal(await readIssueEvidence(github, target, { followDuplicates: true }), null);
});

test("the caller chooses which comment to accept across pages", async () => {
  const github = { rest: async url => url.endsWith("page=1") ? Array(100).fill({ id: 1 }) : [{ id: 2 }] };
  assert.deepEqual(await findComment({ github, path: "issues/1" }, c => c.id === 2), { id: 2 });
});

test("closed, protected or malformed issues do not become open work", () => {
  assert.equal(openIssue({ state: "closed", labels: [] }), false);
  assert.equal(openIssue({ state: "open", labels: [{ name: "Codex" }] }), false);
  assert.throws(() => openIssue({ state: "open" }), /Invalid issue/);
});
