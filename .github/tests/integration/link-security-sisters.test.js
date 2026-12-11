"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { markerFor } = require("../../actions/track-security-alerts/sync-security-alerts");
const { findSisters, linkSisters, sisterRepositories } = require("../../actions/track-security-alerts/link-security-sisters");

const owner = "VanillaIceCube";
const bot = "robocop-security-officer[bot]";
const template = "fullstack-template";
const mera = "mera-mera-no-mi-chest";
const roster = ["agent-hub", template, "infrastructure", "macromapper", mera, "notoli"];
const helper = "backend/apps/feedback/tests/helpers.py";

function managed(repo, number, feed, alerts) {
  const kind = feed === "codeql" ? "code-scanning" : "dependabot";
  const refs = alerts.map(alert => `${kind}:${alert.number}`);
  return {
    number, node_id: `${repo}#${number}`, state: "open", user: { login: bot },
    title: "Make return behavior consistent in the feedback test helper",
    body: [
      markerFor(feed, refs, repo), "## Source alerts", "",
      ...alerts.map((alert, i) => `- [${refs[i]}](${alert.html_url})`),
    ].join("\n"),
  };
}

function dependency(repo, number, name = "yaml", ecosystem = "npm", ghsa = "GHSA-1234-5678-abcd") {
  return {
    number, html_url: `https://github.com/${owner}/${repo}/security/dependabot/${number}`,
    security_advisory: { ghsa_id: ghsa }, dependency: { package: { name, ecosystem } },
  };
}

// Replay the four fixes while they were open. The scan predates the roster edit
// quoted in Mera #12, so the blob at the scan commit differs from the prose.
function feedbackTickets() {
  const tickets = new Map();
  for (const [repo, number, alertNumber, commit] of [
    [template, 475, 34, "18fb91c5950e51658261feb34248592f810e7fe9"],
    ["notoli", 1229, 86, "3cb933a8adb8060afba2d7cc5976b225e9896e48"],
    ["macromapper", 593, 53, "09e1133556fe7164e5ae3c2c7f7128f7d6d0e245"],
    [mera, 12, 1, "620dc771856004b98493c27c9006e00134b50033"],
  ]) {
    const alert = {
      number: alertNumber, html_url: `https://github.com/${owner}/${repo}/security/code-scanning/${alertNumber}`,
      tool: { name: "CodeQL" }, rule: { id: "py/mixed-returns" },
      most_recent_instance: {
        commit_sha: commit,
        location: { path: helper, start_line: 175, end_line: 175, start_column: 5, end_column: 43 },
      },
    };
    const issue = managed(repo, number, "codeql", [alert]);
    if (repo === mera) {
      issue.user.login = owner;
      issue.body = `## Finding\n[CodeQL alert #1](${alert.html_url}) (\`py/mixed-returns\`) remains open in \`${helper}\`. ` +
        "The helper has the same Git blob `f944a9fdf7debcaf7f1e9724b51a545909693e50` in all four apps.\n" +
        "Related work: https://github.com/VanillaIceCube/fullstack-template/issues/475";
    }
    tickets.set(repo, { issues: [issue], alerts: [alert], blob: "a047ce43bffbbd4140f5ed61244560353c95b6ff" });
  }
  return tickets;
}

function fixture(tickets = new Map()) {
  const links = new Map();
  const writes = [];
  const reads = [];
  const messages = [];
  function add(from, to) {
    if (!links.has(from)) links.set(from, new Set());
    links.get(from).add(to);
  }
  const github = {
    rest: {
      issues: { listForRepo: "issues" }, codeScanning: { listAlertsForRepo: "codeql" },
      dependabot: { listAlertsForRepo: "dependabot" },
    },
    async paginate(endpoint, params) {
      const { repo } = params;
      assert.ok(roster.includes(repo));
      assert.deepEqual(params, { repo, owner, state: "open", per_page: 100 });
      reads.push([repo, endpoint]);
      const data = tickets.get(repo);
      return (endpoint === "issues" ? data?.issues : data?.alerts) ?? [];
    },
    async graphql(query, args) {
      if (query.includes("object(expression:")) {
        assert.equal(args.owner, owner);
        const data = tickets.get(args.repo);
        const instance = data.alerts[0].most_recent_instance;
        assert.equal(args.expression, `${instance.commit_sha}:${instance.location.path}`);
        return { repository: { object: data.blob ? { oid: data.blob } : null } };
      }
      if (query.includes("relatesTo(")) {
        const { id, after } = args;
        const ids = [...(links.get(id) ?? [])];
        const offset = Number(after);
        const end = offset + 100;
        return { node: { state: "OPEN", relatesTo: {
          nodes: ids.slice(offset, end).map(id => ({ id })),
          pageInfo: { hasNextPage: end < ids.length, endCursor: String(end) },
        } } };
      }
      assert.match(query, /addRelatesTo\(/);
      writes.push([args.issueId, args.relatedIssueId]);
      add(args.issueId, args.relatedIssueId);
      add(args.relatedIssueId, args.issueId);
    },
  };
  async function discover(repo, feed = "codeql", login = owner) {
    const outputs = {};
    const core = { info: message => messages.push(message), setOutput(key, value) { outputs[key] = value; } };
    await findSisters({ github, context: { repo: { owner: login, repo } }, core, feed });
    return outputs;
  }
  async function publish({ pairs = [] }) {
    await linkSisters({ github, core: { info: message => messages.push(message) }, pairs });
  }
  return { tickets, links, writes, reads, github, add, discover, publish, messages };
}

test("the three managed feedback tickets and the owner's Mera #12 form exactly six verified pairs", async () => {
  const f = fixture(feedbackTickets());
  const before = structuredClone(f.tickets);
  for (const repo of [template, "notoli", "macromapper"]) await f.publish(await f.discover(repo));
  assert.equal(f.writes.length, 6);
  const ids = [...f.tickets.values()].map(data => data.issues[0].node_id);
  for (const id of ids) assert.deepEqual(f.links.get(id), new Set(ids.filter(peer => peer !== id)));
  assert.deepEqual(f.tickets, before);
  assert.deepEqual(await f.discover(mera), {}, "a manual counterpart is never a managed anchor");
  for (const repo of [template, "notoli", "macromapper"]) assert.deepEqual(await f.discover(repo), {});
  assert.equal(f.writes.length, 6);
});

test("a similar title, rule, path or quoted hash cannot substitute for verified CodeQL evidence", async () => {
  for (const change of [
    data => { data.blob = "f".repeat(40); },
    data => { data.blob = null; },
    data => { data.alerts[0].most_recent_instance.location.start_line++; },
    data => { data.alerts[0].most_recent_instance.location.path = "backend/other/helpers.py"; },
    data => { data.alerts[0].most_recent_instance.commit_sha = ""; },
    data => { data.alerts[0].rule.id = "py/other"; },
    data => { data.alerts[0].tool.name = "another scanner"; },
    data => { data.alerts.length = 0; },
    data => { data.issues[0].user.login = "someone-else"; },
    data => { data.issues[0].body = data.issues[0].body.replace(mera, template); },
    data => { data.issues[0].body = data.issues[0].body.replace(helper, "other.py"); },
    data => { data.issues[0].body += "\n" + data.alerts[0].html_url + "2"; },
  ]) {
    const tickets = feedbackTickets();
    change(tickets.get(mera));
    tickets.delete("notoli");
    tickets.delete("macromapper");
    const f = fixture(tickets);
    assert.deepEqual(await f.discover(template), {}, change.toString());
    assert.deepEqual(f.writes, []);
  }
});

test("dependency sisters need a shared advisory, package and ecosystem even across feeds", async () => {
  const f = fixture();
  const left = [dependency("agent-hub", 1), dependency("agent-hub", 2, "second")];
  const right = [
    dependency("infrastructure", 9), dependency("infrastructure", 10, "second"),
    dependency("infrastructure", 11, "something-else"), dependency("infrastructure", 12, "yaml", "pip"),
    dependency("infrastructure", 13, "yaml", "npm", "GHSA-abcd-5678-1234"),
    dependency("infrastructure", 14, "yaml", "npm", "unknown-advisory"),
  ];
  const local = managed("agent-hub", 55, "vulnerability", left);
  f.tickets.set("agent-hub", { issues: [local], alerts: left });
  const peer = managed("infrastructure", 97, "malware", right.slice(0, 2).reverse());
  peer.title = "Remove affected dependencies";
  const other = right.slice(2).map(alert => managed("infrastructure", alert.number, "vulnerability", [alert]));
  f.tickets.set("infrastructure", { issues: [...other, peer], alerts: right });
  const plan = await f.discover("agent-hub", "vulnerability");
  assert.equal(plan.repositories, "agent-hub,infrastructure");
  assert.equal(plan.pairs.length, 1, "two matching alerts still identify just one pair");
  await f.publish(plan);
  assert.deepEqual(f.writes, [["agent-hub#55", "infrastructure#97"]]);
  assert.deepEqual(await f.discover("infrastructure", "malware"), {});
  assert.ok(f.reads.every(([, endpoint]) => endpoint !== "codeql"));
});

test("spoofed authors, bad markers, foreign source URLs, closed issues and PRs cannot select write targets", async () => {
  const f = fixture();
  for (const repo of [template, "notoli"]) {
    const alert = dependency(repo, 14);
    const issue = managed(repo, 1, "vulnerability", [alert]);
    const issues = repo === template ? [issue] : [
      { ...issue, user: { login: "imitator" } },
      { ...issue, body: issue.body.replace("notoli-security-alert", "macromapper-security-alert") },
      { ...issue, body: issue.body.replace("/notoli/", "/macromapper/") },
      { ...issue, body: issue.body.replace("dependabot:14", "dependabot:13") },
      { ...issue, state: "closed" }, { ...issue, pull_request: {} },
    ];
    f.tickets.set(repo, { issues, alerts: [alert] });
  }
  assert.deepEqual(await f.discover(template, "vulnerability"), {});
  assert.ok(!f.reads.some(([repo, endpoint]) => repo === "notoli" && endpoint === "dependabot"));
  assert.deepEqual(sisterRepositories({ owner, repo: template }), roster);
  f.reads.length = 0;
  await f.discover("outside", "codeql");
  await f.discover("notoli", "codeql", "other-owner");
  assert.deepEqual(f.reads, []);
});

test("unchanged coverage finds a later owner-filed peer and preserves existing links on every page", async () => {
  const tickets = feedbackTickets();
  const later = tickets.get(mera);
  tickets.delete(mera);
  const f = fixture(tickets);
  const local = "fullstack-template#475";
  for (let i = 0; i < 100; i++) f.add(local, `manual-${i}`);
  f.add(local, "fullstack-template#other-feed");
  await f.publish(await f.discover(template));
  assert.equal(f.writes.length, 2);
  const existing = new Set(f.links.get(local));
  tickets.set(mera, later);
  const plan = await f.discover(template);
  assert.equal(plan.repositories, `${template},${mera}`);
  assert.equal(plan.pairs.length, 1);
  await f.publish(plan);
  assert.deepEqual(f.links.get(local), new Set([...existing, `${mera}#12`]));
  assert.deepEqual(await f.discover(template), {});
  assert.equal(f.writes.length, 3);
});

test("a new managed ticket and an expanded group find their earlier counterparts", async () => {
  const f = fixture();
  const earlier = [dependency("notoli", 5), dependency("notoli", 6, "additional")];
  f.tickets.set("notoli", {
    issues: earlier.map(alert => managed("notoli", alert.number, "vulnerability", [alert])), alerts: earlier,
  });
  assert.deepEqual(await f.discover("notoli", "vulnerability"), {});
  const alerts = [dependency("macromapper", 27)];
  function publishLater() {
    f.tickets.set("macromapper", { issues: [managed("macromapper", 45, "vulnerability", alerts)], alerts });
    return f.discover("macromapper", "vulnerability").then(f.publish);
  }
  await publishLater();
  assert.deepEqual(f.writes, [["macromapper#45", "notoli#5"]]);
  alerts.push(dependency("macromapper", 31, "additional"));
  await publishLater();
  assert.deepEqual(f.writes, [["macromapper#45", "notoli#5"], ["macromapper#45", "notoli#6"]]);
  await publishLater();
  assert.equal(f.writes.length, 2);
});

test("a transient failure after one successful write retries only missing pairs", async () => {
  const f = fixture(feedbackTickets());
  const graphql = f.github.graphql;
  let attempts = 0;
  f.github.graphql = async (query, args) => {
    if (query.includes("addRelatesTo") && ++attempts === 2) throw new Error("GitHub unavailable");
    return graphql(query, args);
  };
  await assert.rejects(f.publish(await f.discover(template)), /GitHub unavailable/);
  assert.equal(f.writes.length, 1);
  const retry = await f.discover(template);
  assert.equal(retry.pairs.length, 2);
  assert.ok(!retry.repositories.includes("macromapper"));
  await f.publish(retry);
  assert.equal(new Set(f.writes.map(([, peer]) => peer)).size, 3);
  assert.equal(f.writes.length, 3);
  assert.deepEqual(await f.discover(template), {});
});

test("both endpoints must confirm a native relationship, even when the mutation succeeded", async () => {
  const f = fixture(feedbackTickets());
  const graphql = f.github.graphql;
  f.github.graphql = async (query, args) => {
    if (query.includes("addRelatesTo")) {
      f.add(args.issueId, args.relatedIssueId);
      return;
    }
    return graphql(query, args);
  };
  await assert.rejects(f.publish(await f.discover(template)), /Unverified sister link/);
  assert.deepEqual(f.messages.filter(message => message.startsWith("Verified")), []);
  f.github.graphql = graphql;
  await f.publish(await f.discover(template));
  assert.deepEqual(await f.discover(template), {});
});

test("a lost response after GitHub accepted a link does not duplicate it on the next run", async () => {
  const f = fixture(feedbackTickets());
  const graphql = f.github.graphql;
  f.github.graphql = async (query, args) => {
    const result = await graphql(query, args);
    if (query.includes("addRelatesTo")) throw new Error("Connection reset");
    return result;
  };
  await assert.rejects(f.publish(await f.discover(template)), /Connection reset/);
  f.github.graphql = graphql;
  await f.publish(await f.discover(template));
  assert.equal(f.writes.length, 3);
  assert.deepEqual(await f.discover(template), {});
});

test("two callers planning the same pair before either publishes make only one write", async () => {
  const tickets = feedbackTickets();
  tickets.delete(mera);
  tickets.delete("macromapper");
  const f = fixture(tickets);
  const [first, second] = await Promise.all([f.discover(template), f.discover("notoli")]);
  assert.equal(first.pairs.length, 1);
  assert.equal(second.pairs.length, 1);
  await f.publish(first);
  await f.publish(second);
  assert.deepEqual(f.writes, [["fullstack-template#475", "notoli#1229"]]);
});

test("a ticket that closed after discovery cannot receive a stale link", async () => {
  const f = fixture(feedbackTickets());
  const plan = await f.discover(template);
  const graphql = f.github.graphql;
  f.github.graphql = async (query, args) => {
    const data = await graphql(query, args);
    if (args.id === plan.pairs[0].right) data.node.state = "CLOSED";
    return data;
  };
  await assert.rejects(f.publish(plan), /Cannot verify open issue/);
  assert.equal(f.writes.length, 0);
});
