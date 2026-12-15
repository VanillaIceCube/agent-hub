"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { allowed } = require("../../triage/scripts/issue-access");
const { Site, macro, template } = require("../fixtures/site");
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
  const site = new Site();
  const issue = site.issue(macro, 10);
  const visible = site.issue(template, 9);
  const restricted = site.issue(template, 12, { visibility: "PRIVATE" });
  site.results = [issue, visible, restricted];
  const reader = site.services.access(allowed);
  const results = await search(reader, { repo: macro, number: issue.number }, issue);
  assert.deepEqual(results.map(item => item.number), [visible.number]);
});
