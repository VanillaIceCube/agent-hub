"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { TriageError } = require("../../../shared/core/scripts/github");
const { feedbackId } = require("../../triage/scripts/issue-access");
const { Site, plan, notoli, macro, template, infra, hub } = require("../fixtures/site");

for (const repo of [template, infra, hub]) {
  test(`a first shared report can create a planned parent in ${repo}`, async () => {
    const site = new Site();
    const issue = site.feedback();
    const id = feedbackId(issue);
    site.model = () => ({ ...plan, owner: repo.split("/")[1] });
    await site.run(issue);
    const parent = site.parents.get(issue);
    assert.equal(parent.node_id, `${repo}#700`);
    assert.equal(parent.type, plan.type);
    assert.deepEqual(site.values.get(parent), { 1: "P2", 2: "Backend", 3: "M" });
    assert.equal(parent.status.name, "Backlog");
    assert.match(parent.body, /320 pixels/);
    assert.equal(feedbackId(issue), id);
    assert.match(issue.body, /Child of/);
    assert.equal(site.parentPosts, 1);
  });
}

test("feedback recovers a parent after GitHub accepts the POST and drops the response", async () => {
  const site = new Site();
  const issue = site.feedback();
  site.loseParent = true;
  await assert.rejects(site.run(issue), TriageError);
  await site.run(issue);
  assert.equal(site.parentPosts, 1);
  assert.equal(site.parents.get(issue).node_id, `${template}#700`);
  assert.equal(site.calls.length, 1);
});

test("later feedback finds a parent in another shared repo before search indexes it", async () => {
  const site = new Site();
  const first = site.feedback(notoli);
  const second = site.feedback(macro);
  await site.run(first);
  site.model = input => input.shared_owner_hint ? { ...plan, parent: 1 } : { ...plan, owner: "infrastructure" };
  await site.run(second);
  assert.equal(site.parentPosts, 1);
  assert.equal(site.parents.get(first), site.parents.get(second));
  assert.ok(site.peers.some(([a, b]) => a === first && b === second));
});

test("overlapping reports keep their original links when both are replayed", async () => {
  const site = new Site();
  const first = site.feedback(notoli);
  const second = site.feedback(macro);
  site.model = input => input.source === macro ? { ...plan, owner: "infrastructure" } : plan;
  site.onPost = async () => {
    site.onPost = null;
    await site.run(second);
  };
  await site.run(first);
  const writes = site.writes.slice();
  await site.run(first);
  await site.run(second);
  assert.equal(site.parents.get(first).node_id, `${template}#700`);
  assert.equal(site.parents.get(second).node_id, `${infra}#700`);
  assert.deepEqual(site.writes, writes);
});

test("an unavailable parent read cannot start a second parent", async () => {
  const site = new Site();
  const issue = site.feedback();
  const parent = site.issue(template, 446);
  site.results = [parent];
  site.model = () => ({ ...plan, parent: 1 });
  const graphql = site.graphql.bind(site);
  site.graphql = (query, args, ...rest) => {
    if (args.n === 446) throw new TriageError("Timeout");
    return graphql(query, args, ...rest);
  };
  await assert.rejects(site.run(issue), TriageError);
  assert.equal(site.values.get(issue)[1], "P2");
  assert.equal(site.parentPosts, 0);
  site.graphql = graphql;
  await site.run(issue);
  assert.equal(site.parents.get(issue), parent);
  assert.equal(site.calls.length, 1);
});
