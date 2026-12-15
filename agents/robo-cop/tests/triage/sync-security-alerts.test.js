"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { feed, group, issue } = require("../fixtures/alerts");
const { validateGroups } = require("../../triage/scripts/alert-groups");
const { synchronizeSecurityAlerts } = require("../../triage/scripts/sync-security-alerts");

test("omitted-alert draft recovery accounts for each source exactly once before mutation", async () => {
  const source = { feed, alerts: Array.from({ length: 15 }, (_, i) => ({ ref: `dependabot:${i + 1}` })) };
  const draft = [group(source.alerts.slice(0, 12).map(alert => alert.ref), "Sanitized omitted-alert draft")];
  const recovered = validateGroups(source, draft, { recoverOmissions: true });
  assert.deepEqual(recovered.recoveredRefs, ["dependabot:13", "dependabot:14", "dependabot:15"]);
  assert.deepEqual(validateGroups(source, recovered.groups).recoveredRefs, []);
  for (const groups of [draft, [group(["dependabot:1", "dependabot:1"])], [group(["dependabot:999"])], [{ ...group(["dependabot:1"]), summary: "" }]]) {
    let reads = 0;
    await assert.rejects(synchronizeSecurityAlerts({ publish: true, issueGithub: { paginate: async () => { reads++; } }, source, groups, context: { repo: {} } }), /no issues changed/);
    assert.equal(reads, 0);
  }
  assert.throws(() => validateGroups(source, null, { recoverOmissions: true }), /Invalid/);
  assert.throws(() => validateGroups({ alerts: [...source.alerts, source.alerts[0]] }, []), /duplicate source/);
});

function nativeFixture(initialIssues = [], { assignOnCreate = true, promote = false, onRead } = {}) {
  const fields = {
    Domain: { id: 1, options: ["Frontend", "Backend", "Cloud"] },
    Priority: { id: 2, options: ["P0", "P1", "P2", "P3"] },
    Size: { id: 3, options: ["M"] },
  };
  const issues = new Map(initialIssues.map(initial => [initial.number, { state: "open", ...initial }]));
  const values = new Map();
  const events = [];
  let nextNumber = 100;
  let failFieldWrite = false;
  const parents = new Map();
  const peers = [];
  const github = {
    graphql: async (query, args) => {
      if (query.includes("query RelatedIssues")) {
        const nodes = peers.filter(pair => pair.includes(args.id))
          .map(pair => ({ id: pair.find(id => id !== args.id) }));
        const state = args.id === "ISSUE_80" ? "CLOSED" : "OPEN";
        return { node: { state, relatesTo: { nodes, pageInfo: { hasNextPage: false } } } };
      }
      if (query.includes("addRelatesTo")) peers.push([args.issueId, args.relatedIssueId]);
      else if (query.includes("addSubIssue")) parents.set(args.child, args.parent);
      else if (query.includes("resource(url:")) return { resource: { id: "ISSUE_80" } };
      else if (query.includes("parent { id }")) return {
        node: { id: args.id, parent: parents.has(args.id) ? { id: parents.get(args.id) } : null },
      };
      else assert.fail(query);
    },
    paginate: async () => [...issues.values()].filter(candidate => candidate.state === "open"),
    rest: { issues: {
      listForRepo() {},
      get: async ({ issue_number }) => {
        const saved = issues.get(issue_number);
        if (onRead) onRead(saved);
        return { data: saved };
      },
      create: async input => {
        const created = {
          ...input,
          node_id: `ISSUE_${nextNumber}`,
          number: nextNumber++,
          state: "open",
          updated_at: "2026-12-01T00:00:00Z",
          assignees: assignOnCreate ? input.assignees : [],
          status: promote ? { name: "Todo", category: "planned" } : { name: input.status, category: "backlog" },
        };
        issues.set(created.number, created);
        events.push({ create: created.number, assignees: input.assignees, status: input.status });
        return { data: structuredClone(created) };
      },
      update: async ({ issue_number, ...input }) => {
        const saved = issues.get(issue_number);
        Object.assign(saved, input);
        events.push({ issue: issue_number, ...input });
        return { data: saved };
      },
      addAssignees: async ({ issue_number, assignees }) => {
        const saved = issues.get(issue_number);
        saved.assignees = assignees;
        if (!saved.status || saved.status.category === "backlog") saved.status = { category: "planned" };
        return { data: structuredClone(saved) };
      },
    } },
    request: async (route, { owner, repo, issue_number, issue_field_values, headers }) => {
      assert.equal(owner, "repo-owner");
      assert.equal(repo, "fullstack-template");
      assert.ok(issues.has(issue_number));
      assert.equal(headers["X-GitHub-Api-Version"], "2026-03-10");
      const path = "/repos/{owner}/{repo}/issues/{issue_number}/issue-field-values";
      const current = values.get(issue_number) ?? new Map();
      if (route === `GET ${path}`) {
        return { data: [...current].map(([fieldId, value]) => ({ issue_field_id: fieldId, value })) };
      }
      assert.equal(route, `POST ${path}`);
      assert.ok(issue_field_values.length);
      events.push({ fields: issue_number, values: issue_field_values });
      if (failFieldWrite) throw new Error("Native issue-field write failed");
      for (const { field_id, value } of issue_field_values) current.set(field_id, value);
      values.set(issue_number, current);
      return { data: [] };
    },
  };
  async function run(alerts, groups, { parentNumber, sourceFeed = feed, publish = true } = {}) {
    return synchronizeSecurityAlerts({
      issueGithub: github,
      fields,
      parentNumber,
      publish,
      context: { repo: { owner: "repo-owner", repo: "fullstack-template" } },
      core: { info() {} },
      source: { feed: sourceFeed, alerts },
      groups,
    });
  }
  return { fields, issues, values, events, parents, peers, run, setFieldFailure(fail) { failFieldWrite = fail; } };
}

test("native reconciliation preserves existing planning and raises urgent priority", async () => {
  const { fields, issues, values, peers, run } = nativeFixture([
    { ...issue(10, ["dependabot:1"]), status: "In progress", type: { name: "Chore" }, labels: ["triaged"] },
    issue(11, ["dependabot:2"]),
  ]);
  values.set(10, new Map([[fields.Priority.id, "P2"], [fields.Domain.id, "Backend"], [99, "keep"]]));
  const merged = group(["dependabot:1", "dependabot:2"]);
  const alerts = [
    { ref: "dependabot:1", severity: "medium" },
    { ref: "dependabot:2", severity: "critical" },
  ];
  assert.deepEqual(await run(alerts, [merged]), { created: 0, updated: 1, closed: 1 });
  assert.equal(issues.get(10).status, "In progress");
  assert.deepEqual(issues.get(10).type, { name: "Chore" });
  assert.deepEqual(issues.get(10).labels, ["triaged"]);
  assert.equal(values.get(10).get(fields.Priority.id), "P0");
  assert.equal(values.get(10).get(fields.Domain.id), "Backend");
  assert.equal(values.get(10).get(99), "keep");
  assert.equal(values.has(11), false);
  assert.match(issues.get(11).body, /coverage moved to #10/);
  assert.equal(issues.get(11).state_reason, "completed");
  assert.deepEqual(peers, [["ISSUE_11", "ISSUE_10"]]);
  await run(alerts.map(alert => ({ ...alert, severity: "medium" })), [merged]);
  assert.equal(values.get(10).get(fields.Priority.id), "P0");
});

test("a failed native field write leaves one discoverable issue and reruns fill its metadata", async () => {
  const fixture = nativeFixture();
  const alerts = [{ ref: "dependabot:1", severity: "high" }];
  const groups = [group(["dependabot:1"])];
  fixture.setFieldFailure(true);
  await assert.rejects(fixture.run(alerts, groups), /Native issue-field write failed/);
  fixture.setFieldFailure(false);
  assert.deepEqual(await fixture.run(alerts, groups), { created: 0, updated: 1, closed: 0 });
  assert.equal(fixture.issues.size, 1);
  const saved = fixture.issues.get(100);
  assert.equal(saved.type, "Bug");
  assert.equal(saved.status.name, "Backlog");
  assert.equal(Object.hasOwn(saved, "labels"), false);
  assert.deepEqual(saved.assignees, ["repo-owner"]);
  assert.equal(fixture.values.get(100).get(fixture.fields.Domain.id), "Backend");
  assert.equal(fixture.values.get(100).get(fixture.fields.Priority.id), "P1");
  assert.equal(fixture.values.get(100).get(fixture.fields.Size.id), "M");
});

test("new alerts request the owner and Backlog together, including an assignment retry", async () => {
  const alert = { ref: "dependabot:1", severity: "medium" };
  for (const assignOnCreate of [true, false]) {
    const { events, run } = nativeFixture([], { assignOnCreate });
    await run([alert], [group([alert.ref])]);
    const writes = events.filter(event => event.create || event.issue);
    assert.equal(writes.length, assignOnCreate ? 1 : 2);
    for (const write of writes) {
      assert.deepEqual(write.assignees, ["repo-owner"]);
      assert.equal(write.status, "Backlog");
    }
  }
});

test("an owner edit before an assignment retry survives alert intake", async () => {
  const { events, issues, run } = nativeFixture([], {
    assignOnCreate: false,
    onRead(issue) {
      issue.updated_at = "2026-12-01T00:00:05Z";
      issue.status = { name: "Todo", category: "planned" };
      issue.assignees = [{ login: "maintainer" }];
      issue.title = "Owner's edit";
    },
  });
  const alert = { ref: "dependabot:1", severity: "medium" };
  await run([alert], [group([alert.ref])]);
  assert.equal(events.some(event => event.issue), false);
  assert.deepEqual(issues.get(100).assignees, [{ login: "maintainer" }]);
  assert.equal(issues.get(100).status.name, "Todo");
  assert.equal(issues.get(100).title, "Owner's edit");
});

test("a new issue returns to Backlog if GitHub promotes it despite the explicit status", async () => {
  const { issues, run } = nativeFixture([], { promote: true });
  const alert = { ref: "dependabot:1", severity: "medium" };
  await run([alert], [group([alert.ref])]);
  assert.deepEqual(issues.get(100).assignees, ["repo-owner"]);
  assert.equal(issues.get(100).status, "Backlog");
});

test("an owner edit after assignment keeps the new alert in Todo", async () => {
  const { issues, run, events } = nativeFixture([], {
    promote: true,
    onRead(issue) {
      issue.updated_at = "2026-12-01T00:00:05Z";
      issue.status = { category: "planned", name: "Todo" };
    },
  });
  const alert = { ref: "dependabot:1", severity: "medium" };
  await run([alert], [group([alert.ref])]);
  assert.equal(issues.get(100).status.name, "Todo");
  assert.equal(events.some(event => event.issue && event.status === "Backlog"), false);
});

test("a fully planned alert with no priority change makes no field write", async () => {
  const fixture = nativeFixture([issue(10, ["dependabot:1"])]);
  fixture.values.set(10, new Map([[1, "Frontend"], [2, "P3"], [3, "L"]]));
  const alert = { ref: "dependabot:1", severity: "medium" };
  await fixture.run([alert], [group([alert.ref])]);
  assert.ok(!fixture.events.some(event => event.fields));
});

test("urgent alerts preserve higher or unknown manual priorities", async () => {
  for (const priority of ["P0", "Custom"]) {
    const fixture = nativeFixture([issue(10, ["dependabot:1"])]);
    const id = fixture.fields.Priority.id;
    fixture.values.set(10, new Map([[id, priority]]));
    const alert = { ref: "dependabot:1", severity: "high" };
    await fixture.run([alert], [group([alert.ref])]);
    assert.equal(fixture.values.get(10).get(id), priority);
  }
});

test("reconciliation saves the lifecycle note before closing without writing fields", async () => {
  const fixture = nativeFixture([issue(11, ["dependabot:2"])]);
  fixture.setFieldFailure(true);
  assert.deepEqual(await fixture.run([], []), { created: 0, updated: 0, closed: 1 });
  const [history, close] = fixture.events;
  assert.match(history.body, /none of its source alerts remain/);
  assert.equal(close.state, "closed");
  assert.equal(fixture.issues.get(11).body.match(/fullstacktemplate-security-alert-lifecycle/g).length, 1);
  assert.deepEqual(await fixture.run([], []), { created: 0, updated: 0, closed: 0 });
});

test("a cross-feed peer and existing manual parent survive reconciliation", async () => {
  const fixture = nativeFixture([
    { number: 90, node_id: "PARENT", body: "Security remediation" },
    issue(40, ["dependabot:1"], "malware"),
    issue(41, ["dependabot:2"], "malware"),
  ]);
  const alert = { ref: "dependabot:1", severity: "medium" };
  const groups = [group([alert.ref])];
  await fixture.run([alert], groups, { parentNumber: "90" });
  assert.equal(fixture.parents.get("ISSUE_100"), "PARENT");
  assert.deepEqual(fixture.peers, [["ISSUE_100", "ISSUE_40"]]);

  fixture.parents.set("ISSUE_100", "MANUAL_PARENT");
  await fixture.run([alert], groups, { parentNumber: "90" });
  assert.equal(fixture.parents.get("ISSUE_100"), "MANUAL_PARENT");
  assert.deepEqual(fixture.peers, [["ISSUE_100", "ISSUE_40"]]);
});

test("preview and publication reject a managed parent before writing tickets", async () => {
  const fixture = nativeFixture([issue(90, ["dependabot:2"])]);
  const alert = { ref: "dependabot:1", severity: "medium" };
  for (const publish of [false, true]) {
    await assert.rejects(
      fixture.run([alert], [group([alert.ref])], { parentNumber: "90", publish }),
      /separate tracking issue/,
    );
  }
  assert.deepEqual(fixture.events, []);
});

test("CodeQL links a closed tracking issue once across reruns", async () => {
  const fixture = nativeFixture();
  const alert = {
    ref: "code-scanning:1", severity: "medium", rule: "test-rule",
    url: "https://github.com/example/repo/security/code-scanning/1",
    trackingIssues: ["https://github.com/example/repo/issues/80"],
  };
  await fixture.run([alert], [group([alert.ref])], { sourceFeed: "codeql" });
  await fixture.run([alert], [group([alert.ref])], { sourceFeed: "codeql" });
  assert.deepEqual(fixture.peers, [["ISSUE_100", "ISSUE_80"]]);
  assert.ok(fixture.issues.get(100).body.includes(alert.url));
});

test("preview recognizes each caller's historical issues and computes changes without writes", async () => {
  for (const [repo, prefix] of [
    ["notoli", "notoli"], ["macromapper", "macromapper"],
    ["fullstack-template", "fullstacktemplate"], ["infrastructure", "infrastructure"],
  ]) {
    const managed = issue(7, ["dependabot:7"]);
    managed.body = managed.body.replace("fullstacktemplate-security-alert:", prefix + "-security-alert:");
    const other = { ...managed, number: 8, body: managed.body.replace(prefix + "-security-alert:", "foreign-security-alert:") };
    const source = { feed, alerts: [] };
    const plan = await synchronizeSecurityAlerts({
      issueGithub: { rest: { issues: { listForRepo() {} } }, paginate: async () => [managed, other] },
      core: { info() {} }, context: { repo: { owner: "VanillaIceCube", repo } }, source, groups: [],
    });
    assert.deepEqual(plan, { created: 0, updated: 0, closed: 1 });
  }
});
