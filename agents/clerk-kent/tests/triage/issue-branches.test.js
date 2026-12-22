"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { TriageError } = require("../../../shared/core/scripts/github");
const { bestBranch } = require("../../../shared/triage/scripts/find-issue-branch");
const { recordBranch } = require("../../triage/scripts/issue-branches");
const { marker } = require("../../triage/scripts/issue-parents");
const { feedbackId } = require("../../triage/scripts/issue-access");
const { Site, macro, template } = require("../fixtures/site");

test("a contributor's branch reference requires independent PR evidence", async () => {
  const site = new Site();
  const issue = site.issue(macro, 46, {
    user: { login: "contributor" }, body: `[Published branch](https://github.com/${macro}/tree/wrap)`,
  });
  site.branches.add(`${macro}/wrap`);
  const reader = site.services.access([macro]);
  assert.equal(await bestBranch(site.graph(issue), reader), null);
  site.pr(issue, "wrap");
  assert.equal(await bestBranch(site.graph(issue), reader), "wrap");
});

test("multiple closing branches are ambiguous and a manual Development link is preserved", async () => {
  const site = new Site();
  const issue = site.issue(macro, 9);
  site.pr(issue, "first");
  site.pr(issue, "second");
  const reader = site.services.access([macro]);
  assert.equal(await bestBranch(site.graph(issue), reader), null);
  site.linked.add(issue);
  await recordBranch({}, site.graph(issue));
  assert.deepEqual(site.writes, []);
});

test("deleted branches use a public fallback with no credentials", async t => {
  const site = new Site();
  const issue = site.issue(macro, 9, { body: `[Published branch](https://github.com/${macro}/tree/deleted)` });
  const request = t.mock.method(global, "fetch", async () => new Response("", { status: 404 }));
  assert.equal(await bestBranch(site.graph(issue), site.services.access([macro])), null);
  const [url, options] = request.mock.calls[0].arguments;
  assert.equal(url, `https://api.github.com/repos/${macro}/branches/deleted`);
  assert.equal(options.headers.Authorization, undefined);
});

test("a verified branch on a new parent preserves its recovery marker across attachment retries", async () => {
  const site = new Site();
  const issue = site.feedback();
  const placeholder = { node_id: `${template}#700` };
  site.pr(placeholder, "wrap");
  site.pr(placeholder, "possible", false, "Refs #700");
  const graphql = site.graphql.bind(site);
  site.graphql = (query, ...args) => {
    if (query.includes("addSubIssue")) throw new TriageError("Timeout");
    return graphql(query, ...args);
  };
  await assert.rejects(site.run(issue), TriageError);
  const parent = site.issues.get(placeholder.node_id);
  const body = parent.body;
  assert.match(body, /\/tree\/wrap\)/);
  assert.doesNotMatch(body, /\/tree\/possible/);
  assert.ok(body.endsWith(marker(feedbackId(issue))));
  site.graphql = graphql;
  await site.run(issue);
  assert.equal(site.parentPosts, 1);
  assert.equal(site.parents.get(issue), parent);
  assert.equal(parent.body, body);
});
