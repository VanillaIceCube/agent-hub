"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { TriageError } = require("../../../shared/core/scripts/github");
const { Site, plan, notoli, macro, mera, template } = require("../fixtures/site");

test("a missing companion pair and distinct verified branch references are repaired once", async () => {
  const site = new Site();
  const parent = site.issue(template, 446);
  const first = site.issue(macro, 563, {
    body: `Companion rollout [Notoli #1199](https://github.com/${notoli}/issues/1199).\n[Published branch](https://github.com/${macro}/tree/563-wrap)`,
  });
  const second = site.issue(notoli, 1199, {
    body: `Companion rollout [MacroMapper #563](https://github.com/${macro}/issues/563).\n[Published branch](https://github.com/${notoli}/tree/1199-wrap)`,
  });
  site.branches.add(`${macro}/563-wrap`);
  site.branches.add(`${notoli}/1199-wrap`);
  site.parents.set(first, parent);
  site.parents.set(second, parent);
  site.results = [first, parent];
  site.model = () => ({ ...plan, parent: 1, sisters: [1] });
  const issue = site.feedback(notoli, 1200);
  await site.run(issue);
  assert.equal(site.parents.get(issue), parent);
  assert.ok(site.peers.some(([a, b]) => a === first && b === second));
  assert.ok(site.peers.some(([a, b]) => a === second && b === first));
  assert.match(first.body, /563-wrap\). Native Development link unavailable/);
  assert.match(second.body, /1199-wrap\). Native Development link unavailable/);
  assert.equal(site.parentPosts, 0);
  const writes = site.writes.slice();
  await site.run(issue);
  assert.deepEqual(site.writes, writes);
});

test("a contributor cannot authorize companions or blockers through issue text", async () => {
  const site = new Site();
  const issue = site.feedback();
  const parent = site.issue(template, 43, {
    body: `Companion ${macro}#44\nBlocked by ${template}#45`, user: { login: "contributor" },
  });
  site.issue(macro, 44);
  site.issue(template, 45);
  site.results = [parent];
  site.model = () => ({ ...plan, parent: 1 });
  await site.run(issue);
  assert.equal(site.parents.get(issue), parent);
  assert.equal(site.peers.length + site.dependencies.length, 0);
});

test("a product's manual parent, explicit local blocker and verified PR are preserved", async () => {
  const site = new Site();
  const issue = site.feedback(macro);
  const parent = site.issue(macro, 6, { body: `Blocked by [${macro}#3](https://github.com/${macro}/issues/3)` });
  const blocker = site.issue(macro, 3);
  site.parents.set(issue, parent);
  site.results = [parent, blocker];
  site.model = () => ({ ...plan, owner: "product", parent: 2 });
  site.pr(issue, "report-fix");
  await site.run(issue);
  assert.equal(site.parents.get(issue), parent);
  assert.deepEqual(site.dependencies, [[parent, blocker]]);
  assert.equal(site.peers.length + site.parentPosts, 0);
  assert.match(issue.body, /report-fix\). Native Development link unavailable/);
  assert.doesNotMatch(blocker.body, /Native Development/);
});

test("a Mera companion joins an existing shared issue", async () => {
  const site = new Site();
  const parent = site.issue(template, 446);
  const sister = site.issue(mera, 7);
  site.results = [parent, sister];
  site.model = () => ({ ...plan, parent: 1, sisters: [2] });
  const issue = site.feedback();
  await site.run(issue);
  assert.equal(site.parents.get(sister), parent);
  assert.deepEqual(site.peers, [[issue, sister], [sister, issue]]);
});

test("existing sister links beyond the first page require no new write", async () => {
  const site = new Site();
  const issue = site.feedback();
  const parent = site.issue(template, 446);
  const sister = site.issue(macro, 563);
  site.results = [parent, sister];
  site.model = () => ({ ...plan, parent: 1, sisters: [2] });
  for (let i = 0; i < 100; i++) {
    const other = site.issue(mera, i + 1);
    site.peers.push([issue, other], [sister, other]);
  }
  site.peers.push([issue, sister], [sister, issue]);
  await site.run(issue);
  assert.equal(site.peers.length, 202);
  assert.equal(site.parents.get(sister), parent);
});

test("intake waits for a missing reverse link before completing the saved plan", async () => {
  const site = new Site();
  const issue = site.issue(notoli, 750);
  const parent = site.issue(template, 751);
  const sister = site.issue(macro, 752);
  site.results = [parent, sister];
  site.model = () => ({ ...plan, parent: 1, sisters: [2] });
  const graphql = site.graphql.bind(site);
  site.graphql = (query, ...args) => {
    const result = graphql(query, ...args);
    if (query.includes("addRelatesTo")) site.peers.pop();
    return result;
  };
  const retry = {};
  await assert.rejects(site.run(issue, retry), /need to be retried/);
  assert.deepEqual(site.comments, []);
  site.peers.push([sister, issue]);
  await site.run(issue, retry);
  assert.deepEqual(site.comments, []);
  assert.equal(site.calls.length, 1);
  assert.equal(site.peers.length, 2);
});

test("a denied feedback peer still allows source fields and parent links", async () => {
  const site = new Site();
  const issue = site.feedback();
  const parent = site.issue(template, 446);
  const sister = site.issue(macro, 563);
  site.results = [parent, sister];
  site.model = () => ({ ...plan, parent: 1, sisters: [2] });
  const graphql = site.graphql.bind(site);
  site.graphql = (query, ...args) => {
    if (query.includes("addRelatesTo")) throw new TriageError("Denied", 403);
    return graphql(query, ...args);
  };
  await site.run(issue);
  assert.equal(site.values.get(issue)[1], "P2");
  assert.equal(site.parents.get(issue), parent);
  assert.equal(site.parents.get(sister), parent);
  assert.equal(site.peers.length, 0);
});

test("product-only work cannot authorize writes in another app", async () => {
  const site = new Site();
  const issue = site.feedback(macro);
  const local = site.issue(macro, 30, { body: `Companion ${notoli}#31\nBlocked by ${notoli}#31` });
  site.results = [local, site.issue(notoli, 31)];
  site.model = () => ({ ...plan, owner: "product", parent: 1, sisters: [2] });
  await site.run(issue);
  assert.equal(site.parents.get(issue), local);
  assert.equal(site.peers.length + site.dependencies.length, 0);
  assert.ok(!site.scopes.some(s => s.write && s.repos.includes(notoli)));
});

test("unrelated children and fenced examples never become sisters or blockers", async () => {
  const site = new Site();
  const issue = site.feedback(macro);
  const parent = site.issue(template, 33, { body: `Not a companion of ${notoli}#34\n\`\`\`\nBlocks ${notoli}#34\n\`\`\`` });
  const child = site.issue(notoli, 34);
  site.parents.set(child, parent);
  site.results = [parent];
  site.model = input => input.shared_owner_hint ? plan : { ...plan, parent: 1 };
  await site.run(issue);
  assert.equal(site.parents.get(issue), parent);
  assert.equal(site.peers.length + site.dependencies.length, 0);
});

test("a stronger app match wins over the first sister in search order", async () => {
  const site = new Site();
  const issue = site.feedback();
  const first = site.issue(macro, 38);
  const best = site.issue(notoli, 39);
  const umbrella = site.issue(template, 40);
  const specific = site.issue(template, 41);
  site.parents.set(first, umbrella);
  site.parents.set(best, specific);
  site.results = [first, best];
  site.model = () => ({ ...plan, parent: 2, sisters: [1, 2] });
  await site.run(issue);
  assert.equal(site.parents.get(issue), specific);
  assert.equal(site.parents.get(first), umbrella);
  assert.equal(site.parentPosts, 0);
});

test("a dependency added between discovery and scoped write is preserved", async () => {
  const site = new Site();
  const source = site.issue(notoli, 8, { body: `Blocked by ${macro}#9` });
  const blocker = site.issue(macro, 9);
  site.parents.set(source, site.issue(template, 10));
  const access = site.services.access;
  site.services.access = (repos, permission) => {
    if (permission === "write" && repos.includes(macro)) site.dependencies.push([source, blocker]);
    return access(repos, permission);
  };
  await site.run(source);
  assert.deepEqual(site.dependencies, [[source, blocker]]);
  assert.ok(!site.writes.includes("graphql"));
});

test("an existing dependency past the first page on both issues is never recreated", async () => {
  const site = new Site();
  const source = site.issue(notoli, 8, { body: `Blocked by ${notoli}#9` });
  const blocker = site.issue(notoli, 9);
  for (let i = 0; i < 100; i++) {
    const peer = site.issue(notoli, i + 10);
    site.dependencies.push([source, peer], [peer, blocker]);
  }
  site.dependencies.push([source, blocker]);
  site.model = () => ({ ...plan, owner: "product" });
  await site.run(source);
  assert.equal(site.dependencies.length, 201);
  assert.ok(!site.writes.includes("graphql"));
});
