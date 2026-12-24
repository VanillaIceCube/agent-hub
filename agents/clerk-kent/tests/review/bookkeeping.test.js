"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { readRecords, updateRecords } = require("../../review/scripts/bookkeeping");
const { pr, client } = require("../../../shared/tests/fixtures/review");

async function fixture({ author = "VanillaIceCube", body = "Owner notes\n\nRefs #41" } = {}) {
  const event = { ...pr, title: "Original title", body, head: { ...pr.head, ref: "41-app" }, user: { login: author } };
  const live = structuredClone(event);
  const { github, context } = client(live);
  context.payload.pull_request = event;
  const notes = [];
  const login = "clerk-kent-bookkeeper[bot]";
  const calls = [];
  const links = new Set();
  const issue = { repository: { nameWithOwner: pr.base.repo.full_name, isPrivate: false },
    issueType: { name: "Enhancement" }, issueFieldValues: { nodes: [] },
    id: "issue41", number: 41, title: "Feature", body: "Preserve the input", state: "OPEN",
    labels: { nodes: [], pageInfo: {} } };
  github.graphql = async (query, vars) => {
    if (vars.ids) {
      const nodes = vars.ids.map(id => ({ ...issue, id, number: Number(id.slice(5)) }));
      return { nodes, repository: { pullRequest: { closingIssuesReferences: { nodes: [] } } } };
    }
    if (query.includes("closingIssuesReferences")) {
      return { repository: { pullRequest: { closingIssuesReferences: { nodes: [], pageInfo: {} } } } };
    }
    if (query.includes("addRelatesTo")) {
      calls.push("link");
      links.add(vars.issueId);
      links.add(vars.relatedIssueId);
      return {};
    }
    if (query.includes("node(id:")) {
      const other = vars.id === "issue41" ? "issue42" : "issue41";
      return { node: { state: "OPEN", relatesTo: { nodes: links.has(other) ? [{ id: other }] : [], pageInfo: {} } } };
    }
    return { repository: { issue: { ...issue, repository: { nameWithOwner: vars.owner + "/" + vars.repo, isPrivate: false },
      number: vars.number, id: "issue" + vars.number } } };
  };
  github.paginate = async () => structuredClone(notes);
  github.rest.issues = {
    createComment: async args => {
      assert.equal(args.issue_number, 41);
      calls.push("comment");
      notes.push({ id: 1, user: { login }, body: args.body });
      return { data: notes[0] };
    },
    getComment: async () => ({ data: notes[0] }),
    updateComment: async args => { calls.push("edit"); notes[0].body = args.body; },
  };
  github.rest.pulls.update = async args => {
    calls.push("pr");
    for (const field of ["body", "title"]) if (field in args) live[field] = args[field];
  };
  const plan = { title: "Preserve input", summary: "Retains the original input.", progress: [{ issue: 41, update: "Tests passed." }] };
  const snapshot = await readRecords(github, context);
  const request = { github, context, login, hash: snapshot.hash, plan, syncReviewLane: () => false };
  return { request, live, notes, calls, issue };
}

test("reruns maintain one verified progress record and preserve owner text around the managed section", async () => {
  const { request, live, calls, notes } = await fixture({ body: "Owner notes\nRefs #41\nRelated: #42" });
  const result = await updateRecords(request);
  assert.ok(result[0] && result[1]);
  assert.deepEqual(calls, ["comment", "link", "pr"]);
  assert.ok(live.body.startsWith("Owner notes\nRefs #41\nRelated: #42"));
  assert.match(notes[0].body, /tree\/41-app/);
  live.body += "\nMore human notes.";
  request.hash = (await readRecords(request.github, request.context)).hash;
  assert.deepEqual(await updateRecords(request), []);
  request.plan.progress[0].update = "Tests and build verified.";
  request.plan.summary = "An updated description.";
  await updateRecords(request);
  assert.deepEqual(calls, ["comment", "link", "pr", "edit", "pr"]);
  assert.equal(notes.length, 1);
  assert.match(notes[0].body, /build verified/);
  assert.ok(live.body.endsWith("More human notes."));
});

test("review evidence distinguishes the native issue type from custom fields", async () => {
  const { request, issue } = await fixture();
  const read = async () => (await readRecords(request.github, request.context)).records.issues[0];
  assert.equal((await read()).issueType, "Enhancement");
  issue.issueType = null;
  assert.equal((await read()).issueType, null);
});

test("incidental mentions, fenced examples, unauthorized authors and unrelated targets cannot authorize writes", async () => {
  for (const opts of [{ body: "See #41" }, { body: "<!--\nRefs #41\n-->" }, { body: "```\nRefs #41\n```" }, { body: "Refs #54" },
    { body: "Refs VanillaIceCube/notoli#41" }, { author: "dependabot[bot]" }]) {
    const { request, calls } = await fixture(opts);
    await assert.rejects(updateRecords(request), /target/);
    assert.deepEqual(calls, []);
  }
});

test("stale evidence, concurrent edits and failed readbacks prevent a success receipt", async () => {
  const { request, issue, live, calls } = await fixture();
  issue.body += " New requirement";
  await assert.rejects(updateRecords(request), /evidence changed/);
  issue.body = "Preserve the input";
  live.title = "Changed during review";
  await assert.rejects(updateRecords(request), /evidence changed/);
  assert.deepEqual(calls, []);
  const other = await fixture();
  other.request.github.rest.issues.getComment = async () => ({ data: { body: "Changed" } });
  await assert.rejects(updateRecords(other.request), /verify the progress/);
  assert.deepEqual(other.calls, ["comment"]);
});

test("a title-only change handles an empty description and preserves ticket references", async () => {
  const { request, live } = await fixture({ body: null });
  request.plan = { title: "Keep the original input", summary: null, progress: [] };
  assert.match((await updateRecords(request))[1], /title/);
  assert.equal(live.body, null);
  live.title = "Preserve original input for #41";
  request.hash = (await readRecords(request.github, request.context)).hash;
  assert.deepEqual(await updateRecords(request), []);
  assert.match(live.title, /#41/);
});

test("a PR moved to draft or a different branch loses write eligibility", async () => {
  for (const update of [live => { live.draft = true; }, live => { live.head.ref = "other"; }]) {
    const { request, live, calls } = await fixture();
    update(live);
    await assert.rejects(updateRecords(request), /records changed/);
    assert.deepEqual(calls, []);
  }
});

test("comment pagination cannot authorize writes after the PR or issue changes", async () => {
  for (const change of [
    ({ live }) => { live.draft = true; },
    ({ live }) => { live.body = "Ticket removed"; },
    ({ issue }) => { issue.state = "CLOSED"; },
    ({ issue }) => { issue.labels.nodes.push({ name: "codex" }); },
  ]) {
    const sample = await fixture();
    const { request, calls } = sample;
    request.github.paginate = async () => { change(sample); return []; };
    request.syncReviewLane = () => assert.fail("Unexpected project write");
    await assert.rejects(updateRecords(request), /changed/);
    assert.deepEqual(calls, []);
  }
});

test("a native link and an explicit reference use one filtered issue snapshot", async () => {
  const { request, issue } = await fixture();
  issue.body = "Acceptance criteria<details>Hidden diagnostics</details>";
  let queries = 0;
  request.github.graphql = async () => {
    queries++;
    return { repository: { pullRequest: { closingIssuesReferences: { nodes: [issue], pageInfo: {} } } } };
  };
  const { records, linked } = await readRecords(request.github, request.context);
  assert.equal(queries, 1);
  assert.equal(records.issues.length, 1);
  assert.equal(records.issues[0].description, "Acceptance criteria");
  assert.equal(linked[0].description, records.issues[0].description);
  assert.doesNotMatch(JSON.stringify(records), /Hidden diagnostics/);
});

test("a partial failure keeps only verified receipts and stops subsequent writes", async () => {
  const { request, calls } = await fixture();
  request.syncReviewLane = () => { throw new Error("Board unavailable"); };
  const progress = { receipts: [] };
  await assert.rejects(updateRecords(request, progress), /Board unavailable/);
  assert.deepEqual(calls, ["comment"]);
  assert.deepEqual(progress.receipts, ["Verified progress on #41."]);
  assert.match(progress.step, /project lane/);
});
