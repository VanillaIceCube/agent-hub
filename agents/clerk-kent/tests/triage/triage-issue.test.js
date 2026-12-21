"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { TriageError } = require("../../../shared/core/scripts/github");
const { classifier } = require("../../triage/scripts/triage-issue");
const { parentId } = require("../../triage/scripts/feedback-tickets");
const { Site, plan, bot, owner, notoli, macro, mera, template } = require("../fixtures/site");

const roboCop = { id: 302414617, login: "robocop-security-officer[bot]" };

test("owner choices and description survive while a missing field is filled", async () => {
  const site = new Site();
  const issue = site.issue(macro, 51, {
    title: "My title", body: "Preserve this.", type: { name: "Bug" }, labels: [{ name: "custom" }],
    assignees: [{ login: "other" }], status: { name: "Todo" },
  });
  site.values.set(issue, { 1: "P0", 3: "L" });
  const original = structuredClone(issue);
  site.services.laneFor = () => "Todo";
  site.model = () => ({ ...plan, owner: "product" });
  await site.run(issue);
  assert.deepEqual(issue, original);
  assert.deepEqual(site.values.get(issue), { 1: "P0", 2: "Backend", 3: "L" });
  assert.equal(site.parentPosts, 0);
  assert.equal(site.calls[0].input.title, "My title");
  assert.deepEqual(site.comments, []);
});

test("assignment includes Backlog in the same request and respects owner changes during classification", async () => {
  for (const edited of [false, true]) {
    const site = new Site();
    const issue = site.issue(macro, 52);
    site.model = () => {
      if (edited) issue.status = { name: "Todo", category: "planned" };
      return { ...plan, owner: "product" };
    };
    const rest = site.rest.bind(site);
    const updates = [];
    site.rest = async (path, data, method, ...args) => {
      if (method === "PATCH") updates.push(data);
      return rest(path, data, method, ...args);
    };
    await site.run(issue);
    assert.equal(updates.length, 1);
    assert.deepEqual(updates[0].assignees, [owner]);
    assert.equal(updates[0].status, edited ? undefined : "Backlog");
    issue.status = { name: "Todo", category: "planned" };
    issue.body = "Owner's later edit";
    await site.run(issue);
    assert.equal(updates.length, 1);
    assert.equal(issue.status.name, "Todo");
    assert.equal(issue.body, "Owner's later edit");
  }
});

test("Clerk Kent restores Backlog after automatic assignment unless the owner intervenes", async () => {
  for (const edited of [false, true]) {
    const site = new Site();
    const issue = site.issue(macro, 53);
    site.model = () => ({ ...plan, owner: "product" });
    const rest = site.rest.bind(site);
    site.rest = async (path, data, ...args) => {
      const result = await rest(path, data, ...args);
      if (!data?.assignees) return result;
      issue.status = { category: "planned", name: "Todo" };
      const assigned = structuredClone(issue);
      if (edited) issue.updated_at = "2026-12-07T00:00:00Z";
      return assigned;
    };
    await site.run(issue);
    assert.equal(issue.status.name, edited ? "Todo" : "Backlog");
  }
});

test("a missing field option prevents a partial write and a retry keeps the original plan", async () => {
  const site = new Site();
  const issue = site.issue(macro, 54);
  site.model = () => ({ ...plan, owner: "product" });
  const graphql = site.graphql.bind(site);
  site.graphql = (query, ...args) => {
    const result = graphql(query, ...args);
    const fields = result.repository?.issueFields;
    if (fields) fields.nodes.find(field => field.name === "size").options = [];
    return result;
  };
  const retry = {};
  await assert.rejects(site.run(issue, retry), TriageError);
  assert.deepEqual(site.values.get(issue), {});
  site.graphql = graphql;
  await site.run(issue, retry);
  assert.deepEqual(site.values.get(issue), { 1: "P2", 2: "Backend", 3: "M" });
  assert.equal(site.calls.length, 1);
});

test("an integration's empty issue gets defaults once across manual runs", async () => {
  const site = new Site();
  const issue = site.issue(mera, 52, { user: { login: "github-actions[bot]" }, body: null, status: null });
  site.model = () => ({ ...plan, owner: "product" });
  await site.run(issue);
  assert.deepEqual(issue.assignees, [owner]);
  assert.equal(issue.status.name, "Backlog");
  assert.equal(issue.type, "Enhancement");
  assert.equal(issue.body, null);
  assert.deepEqual(site.values.get(issue), { 1: "P2", 2: "Backend", 3: "M" });
  const writes = site.writes.slice();
  await site.run(issue);
  assert.deepEqual(site.writes, writes);
  assert.equal(site.calls.length, 2);
  assert.deepEqual(site.comments, []);
});

test("Clerk Kent ignores its own non-feedback issues and malformed feedback markers", async () => {
  const site = new Site();
  const issue = site.issue(mera, 56, { user: { login: bot } });
  await site.run(issue);
  issue.labels.push({ name: "user-feedback" });
  issue.body = `<!-- public-feedback:${"-".repeat(36)} -->`;
  await site.run(issue);
  assert.equal(site.calls.length + site.writes.length + site.lanes.length, 0);
});

test("RoboCop issues and generated parents skip both the board helper and the model", async () => {
  const site = new Site();
  const issue = site.issue(notoli, 53, { body: "<!-- feedback-shared-parent-v1:11111111-2222-3333-4444-555555555555 -->" });
  for (const user of [
    { ...roboCop, login: "renamed[bot]" }, { login: roboCop.login },
    { login: bot }, { id: 365109135, login: "renamed[bot]" },
  ]) {
    issue.user = user;
    await site.run(issue);
  }
  assert.equal(site.calls.length + site.writes.length + site.lanes.length, 0);
});

test("RoboCop can be a parent, blocker and sister without receiving field updates", async () => {
  const site = new Site();
  const issue = site.issue(notoli, 80, { body: `Blocked by ${template}#81` });
  const parent = site.issue(template, 81, { user: roboCop });
  const sister = site.issue(macro, 82, { user: roboCop });
  site.results = [parent, sister];
  site.model = () => ({ ...plan, parent: 1, sisters: [2] });
  await site.run(issue);
  assert.equal(site.parents.get(issue), parent);
  assert.equal(site.parents.get(sister), parent);
  assert.deepEqual(site.peers, [[issue, sister], [sister, issue]]);
  assert.deepEqual(site.dependencies, [[issue, parent]]);
  for (const target of [parent, sister]) {
    assert.deepEqual(site.values.get(target), {});
    assert.equal(target.type, undefined);
    assert.equal(target.assignees, undefined);
  }
  assert.equal(site.parentPosts, 0);
});

test("app feedback reuses a RoboCop parent", async () => {
  const site = new Site();
  const issue = site.feedback();
  const parent = site.issue(template, 84, { user: roboCop });
  site.results = [parent];
  site.model = () => ({ ...plan, parent: 1 });
  await site.run(issue);
  assert.equal(site.parents.get(issue), parent);
  assert.deepEqual(site.values.get(parent), {});
  assert.equal(site.parentPosts, 0);
});

test("manual parent and late owner edits take precedence", async () => {
  const site = new Site();
  const issue = site.issue(notoli, 61);
  const parent = site.issue(template, 62);
  site.parents.set(issue, parent);
  site.model = () => {
    Object.assign(issue, { type: "Research", assignees: ["maintainer"] });
    return plan;
  };
  await site.run(issue);
  assert.equal(issue.type, "Research");
  assert.deepEqual(issue.assignees, ["maintainer"]);
  assert.equal(site.parents.get(issue), parent);
  assert.equal(site.parentPosts, 0);
});

test("partial fields and a lost parent response recover from a single pending plan", async () => {
  const site = new Site();
  const issue = site.issue(notoli, 56);
  site.loseParent = site.failFields = true;
  const retry = {};
  await assert.rejects(site.run(issue, retry), TriageError);
  assert.deepEqual(site.comments, []);
  site.failFields = false;
  await site.run(issue, retry);
  const parent = site.parents.get(issue);
  await site.run(parent);
  assert.equal(site.calls.length, 1);
  await site.run(issue);
  assert.equal(parent.node_id, `${template}#700`);
  assert.equal(site.parentPosts, 1);
  assert.deepEqual(site.values.get(issue), { 1: "P2", 2: "Backend", 3: "M" });
  assert.deepEqual(site.values.get(parent), site.values.get(issue));
  assert.deepEqual(site.comments, []);
  assert.equal(parentId("I_source"), "391448f1-2b2f-51a5-af16-31f67f3498ed");
});

test("the owning repo's ticket becomes the parent and logs branch evidence without commenting", async t => {
  const log = t.mock.method(console, "info", () => {});
  const site = new Site();
  const body = `Companion ${notoli}#58\nBlocked by ${macro}#59\n[Published branch](https://github.com/${template}/tree/57-shared)`;
  const issue = site.issue(template, 57, { body });
  const sister = site.issue(notoli, 58);
  const blocker = site.issue(macro, 59);
  site.branches.add(`${template}/57-shared`);
  await site.run(issue);
  assert.equal(site.parents.get(sister), issue);
  assert.deepEqual(site.dependencies, [[issue, blocker]]);
  assert.equal(issue.body, body);
  assert.match(log.mock.calls[0].arguments[0], /\/tree\/57-shared/);
  assert.deepEqual(site.comments, []);
  assert.equal(site.parentPosts + site.peers.length, 0);
});

test("selection follows the verified issue when candidate order changes", () => {
  const a = { repo: macro, number: 1, title: "one", excerpt: "" };
  const b = { repo: template, number: 5, title: "two", excerpt: "" };
  const evidence = { number: 12, input: { source: notoli, candidates: [a, b] } };
  const decide = classifier({ evidence, plan: { ...plan, parent: 2, sisters: [1] } },
    { repo: notoli, number: 12 });
  const result = decide({ source: notoli, candidates: [{ ...b, index: 1 }, { ...a, index: 2 }] });
  assert.equal(result.parent, 1);
  assert.deepEqual(result.sisters, [2]);
  assert.throws(() => decide({ source: notoli, shared_owner_hint: template, candidates: [{ ...a, title: "new" }] }));
});
