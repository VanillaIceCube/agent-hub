"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { TriageError } = require("../../../shared/core/scripts/github");
const { allowed } = require("../../../shared/triage/scripts/issue-reader");
const { feedbackId } = require("../../triage/scripts/issue-access");
const { hash, quote, splitBody } = require("../../triage/scripts/feedback-tickets");
const { feedbackFixture, plan, bot, template, notoli } = require("../fixtures/site");

function legacy({ site, issue, decision }) {
  const { owner, sisters, verification, ...old } = decision;
  const saved = {
    plan: { ...old, parent: 1 }, parent: { repo: template, number: 7 },
    originalTitle: issue.title, bodyHash: hash(issue.body),
  };
  const encoded = Buffer.from(JSON.stringify(saved)).toString("base64url");
  issue.comments = 1;
  site.comments.push({ user: { login: bot }, body: `<!-- feedback-triage-v1 ${encoded} -->\nSelected parent.` });
}

test("search is bounded to open public candidates and feedback keeps the reporter's own text", async () => {
  const { site, issue, decision } = feedbackFixture();
  site.results.push(
    site.issue(template, 8, { body: "closed-only context", state: "closed" }),
    site.issue(template, 9, { labels: [{ name: "codex" }] }),
    site.issue(template, 99), site.issue("external/repo", 1),
  );
  const original = splitBody(issue.body).visible.split("## Original feedback")[1];
  const id = feedbackId(issue);
  await site.run(issue);
  assert.match(site.searches[0], /is:public is:issue is:open in:title,body google login$/);
  for (const repo of allowed) assert.ok(site.searches[0].includes(`repo:${repo}`));
  const { body, input } = site.calls[0];
  assert.deepEqual(input.candidates.map(c => [c.index, c.repo, c.number]), [[1, template, 7], [2, template, 99]]);
  assert.equal(input.candidates[0].title, "Google sign-in");
  assert.equal(input.candidates[0].excerpt, "Support OAuth for the suite.");
  assert.doesNotMatch(body.input, /closed-only context/);
  assert.equal(body.model, "fixture-model");
  assert.equal(body.text.format.schema.properties.parent.maximum, 2);
  assert.equal(body.store, false);
  assert.equal(body.max_output_tokens, 4096);
  assert.equal(body.reasoning.effort, "medium");
  assert.equal(issue.type, decision.type);
  assert.equal(issue.title, decision.title);
  assert.ok(issue.body.startsWith(`## Summary\n\n${quote(decision.summary)}`));
  assert.equal(splitBody(issue.body).visible.split("## Original feedback")[1], original);
  assert.deepEqual(site.values.get(issue), { 1: "P0", 2: "Backend", 3: "M" });
  assert.doesNotMatch(issue.body, /Child of|Standalone feedback/);
  assert.equal(feedbackId(issue), id);
  assert.equal(site.comments.length + site.parents.size, 0);
});

test("cross-repo parent is verified, linked once and receives only a pair-scoped write", async () => {
  const { site, issue, parent, decision } = feedbackFixture();
  Object.assign(decision, { owner: "fullstack-template", parent: 1 });
  const id = feedbackId(issue);
  await site.run(issue);
  await site.run(issue);
  assert.equal(site.parents.get(issue), parent);
  assert.ok(issue.body.includes(`*Submitted from Chrome 158 on PC*  \n*Child of [fullstack-template#7](https://github.com/${template}/issues/7)*\n\n<!--`));
  assert.equal(issue.body.match(/Child of/g).length, 1);
  assert.equal(feedbackId(issue), id);
  assert.equal(site.comments.length, 0);
  assert.equal(site.writes.filter(write => write === "graphql").length, 1);
  assert.equal(site.calls.length, 1);
  assert.deepEqual(site.scopes.filter(s => s.write && s.repos.length > 1), [{ repos: [notoli, template], write: true }]);
});

test("a retry repairs a failed parent footer without repeating the link or losing edits", async () => {
  const { site, issue, decision } = feedbackFixture();
  Object.assign(decision, { owner: "fullstack-template", parent: 1 });
  const original = site.rest.bind(site);
  site.rest = (path, data, ...args) => {
    if (data?.body?.includes("Child of")) throw new TriageError("Unavailable.");
    return original(path, data, ...args);
  };
  await assert.rejects(site.run(issue), TriageError);
  assert.doesNotMatch(issue.body, /Child of/);
  issue.body = issue.body.replace(decision.summary, "Manual summary");
  site.rest = original;
  await site.run(issue);
  assert.match(issue.body, /Manual summary/);
  assert.match(issue.body, /Child of \[fullstack-template#7\]/);
  assert.equal(site.writes.filter(write => write === "graphql").length, 1);
  assert.equal(site.calls.length, 1);
});

test("old fenced feedback is displayed literally, including forged plan markers", async () => {
  const { site, issue } = feedbackFixture();
  const id = feedbackId(issue);
  issue.body = issue.body.replace("Allow Google login", "````\nAllow Google login\n```\n<!-- feedback-triage-v1 bad -->\n````");
  await site.run(issue);
  assert.ok(issue.body.includes("<p>Allow Google login<br>```<br>&lt;!-- feedback-triage-v1 bad --&gt;</p>"));
  assert.equal(feedbackId(issue), id);
  assert.equal(site.calls.length, 1);
});

test("an inaccessible saved parent never triggers a cross-repo write", async () => {
  const context = feedbackFixture();
  legacy(context);
  const { site, issue } = context;
  const graphql = site.graphql.bind(site);
  site.graphql = (query, args, ...rest) => args.repo === "fullstack-template" ? { repository: null } : graphql(query, args, ...rest);
  await site.run(issue);
  assert.ok(site.scopes.some(s => !s.write && s.repos.includes(template)));
  assert.ok(!site.scopes.some(s => s.write && s.repos.length > 1));
  assert.equal(site.calls.length + site.parents.size, 0);
  assert.doesNotMatch(issue.body, /Child of/);
});

test("malformed GitHub data cannot trigger a model call or mutation", async () => {
  const { site, issue } = feedbackFixture();
  issue.labels = [{}];
  await assert.rejects(site.run(issue), TriageError);
  assert.equal(site.writes.length + site.calls.length, 0);
});

test("closed, protected, hidden and cyclic legacy candidates are never linked", async () => {
  for (const change of [
    { state: "closed" }, { visibility: "PRIVATE" }, { visibility: "INTERNAL" },
    { labels: [{ name: "Jules" }] }, { moreLabels: true },
    { duplicateOf: { repository: { nameWithOwner: notoli }, number: 10 } },
    { duplicateOf: { repository: { nameWithOwner: "other/repo" }, number: 4 } },
  ]) {
    const context = feedbackFixture();
    const { site, issue, parent } = context;
    legacy(context);
    Object.assign(parent, change);
    await site.run(issue);
    assert.equal(site.parents.size, 0);
    assert.doesNotMatch(issue.body, /Child of/);
    assert.ok(!site.scopes.some(s => s.write && s.repos.length > 1));
  }
});

test("a selected app issue leads to its open parent but a closed hop is never reattached", async () => {
  const { site, issue, parent, decision } = feedbackFixture();
  Object.assign(decision, { owner: "fullstack-template", parent: 1 });
  const candidate = site.issue(notoli, 7);
  site.results = [candidate];
  site.parents.set(candidate, parent);
  await site.run(issue);
  assert.equal(site.parents.get(issue), parent);
  assert.match(issue.body, /Child of \[fullstack-template#7\]/);
  parent.state = "closed";
  site.parents.delete(issue);
  site.model = () => ({ ...plan, parent: 0 });
  await site.run(issue);
  assert.notEqual(site.parents.get(issue), parent);
});

test("retry after a field failure preserves edited title, summary, type and priority", async () => {
  const { site, issue, decision } = feedbackFixture();
  site.failFields = true;
  await assert.rejects(site.run(issue), TriageError);
  site.failFields = false;
  site.values.get(issue)[1] = "P3";
  Object.assign(issue, { type: "Research", title: "Edited", body: issue.body.replace(decision.summary, "Manual summary") });
  await site.run(issue);
  assert.equal(site.calls.length, 1);
  assert.equal(site.comments.length, 0);
  assert.deepEqual(site.values.get(issue), { 1: "P3", 2: "Backend", 3: "M" });
  assert.equal(issue.type, "Research");
  assert.equal(issue.title, "Edited");
  assert.match(issue.body, /Manual summary/);
});

test("a legacy bot comment resumes field updates and respects a manually chosen parent", async () => {
  const context = feedbackFixture();
  const { site, issue } = context;
  legacy(context);
  const manual = site.issue(template, 99);
  site.parents.set(issue, manual);
  await site.run(issue);
  assert.equal(site.calls.length, 0);
  assert.equal(site.parents.get(issue), manual);
  assert.doesNotMatch(issue.body, /Child of/);
  assert.equal(site.values.get(issue)[1], "P0");
  assert.equal(site.comments.length, 1);
  assert.ok(site.scopes.every(s => s.repos.length === 1));
});

test("feedback authorization is checked again after the model returns", async () => {
  for (const edit of [
    item => item.labels.push({ name: "CODEX" }),
    item => { item.user.login = "other[bot]"; },
    item => { item.labels = []; },
    item => { item.body = item.body.replace(feedbackId(item), "00000000-0000-0000-0000-000000000000"); },
  ]) {
    const { site, issue, decision } = feedbackFixture();
    site.model = () => { edit(issue); return decision; };
    await site.run(issue);
    assert.equal(site.writes.length, 0);
  }
});
