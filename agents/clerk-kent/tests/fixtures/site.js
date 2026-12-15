"use strict";

const assert = require("node:assert/strict");
const { intake } = require("../../triage/scripts/triage-issue");
const { TriageError } = require("../../../shared/core/scripts/github");
const { allowed } = require("../../triage/scripts/issue-access");
const { fields } = require("../../triage/scripts/classify-issue");

const owner = "vanillaicecube";
const bot = "clerk-kent-bookkeeper[bot]";
const notoli = `${owner}/notoli`;
const macro = `${owner}/macromapper`;
const mera = `${owner}/mera-mera-no-mi-chest`;
const template = `${owner}/fullstack-template`;
const infra = `${owner}/infrastructure`;
const hub = `${owner}/agent-hub`;
const now = "2026-12-06T20:00:00Z";
const plan = {
  type: "Enhancement", priority: "P2", domain: "Backend", size: "M",
  title: "Wrap feedback text", summary: "Display feedback in wrapping quotes.",
  verification: "Submit a long report and inspect the issue at 320 pixels.",
  owner: "fullstack-template", parent: 0, sisters: [],
};

function repoOf(issue) {
  return issue.node_id.split("#")[0];
}

function reference(issue) {
  return {
    repository: { nameWithOwner: repoOf(issue), visibility: issue.visibility ?? "PUBLIC" },
    id: issue.node_id, title: issue.title, number: issue.number,
  };
}

class Site {
  issues = new Map();
  parents = new Map();
  peers = [];
  dependencies = [];
  values = new Map();
  comments = [];
  writes = [];
  scopes = [];
  searches = [];
  results = [];
  calls = [];
  lanes = [];
  branches = new Set();
  events = new Map();
  linked = new Set();
  model = () => plan;

  services = {
    laneFor: id => {
      this.lanes.push(id);
      return "Backlog";
    },
    access: (repos, permission = "read") => {
      const write = permission === "write";
      assert.ok(repos.every(repo => allowed.includes(repo)));
      if (write) assert.ok(new Set(repos).size <= 2);
      this.scopes.push({ repos, write });
      return {
        rest: async (path, data, method) => {
          if (data) assert.ok(write);
          const response = await this.rest(path, data, method, repos, write);
          return structuredClone(response);
        },
        graphql: (query, args) => {
          if (query.trim().startsWith("mutation")) {
            assert.ok(write);
            this.writes.push("graphql");
          }
          return this.graphql(query, args, repos);
        },
      };
    },
    send: async (body, options) => {
      const input = JSON.parse(body.input);
      this.calls.push({ body, input, options });
      const answer = await this.model(input);
      const part = { type: "output_text", text: JSON.stringify(answer) };
      return JSON.stringify({ status: "completed", output: [{ type: "message", content: [part] }] });
    },
  };

  run(issue) {
    return intake({
      repo: repoOf(issue), number: issue.number,
      model: "fixture-model",
    }, this.services);
  }

  issue(repo, number, changes = {}) {
    const item = {
      number, node_id: `${repo}#${number}`, title: "Wrap feedback text", body: "", state: "open", labels: [],
      user: { login: owner }, comments: 0, created_at: now, updated_at: now,
      status: { name: "Backlog", category: "backlog" }, ...changes,
    };
    this.issues.set(item.node_id, item);
    this.values.set(item, {});
    return item;
  }

  feedback(repo = notoli, number = 10) {
    const id = `00000000-0000-0000-0000-${number.toString(16).padStart(12, "0")}`;
    return this.issue(repo, number, {
      user: { login: bot }, labels: [{ name: "user-feedback" }],
      body: `## Summary\n\nWrap feedback\n\n## Original feedback\n\nDisplay narrow feedback as wrapping text.\n\n<!-- public-feedback:${id} -->`,
    });
  }

  pr(issue, name, closes = true, body = "") {
    const repo = repoOf(issue);
    const id = issue.node_id;
    if (!this.events.has(id)) this.events.set(id, []);
    this.events.get(id).push({
      willCloseTarget: closes,
      source: {
        title: "Wrap text", body, headRefName: name,
        headRepository: { nameWithOwner: repo, visibility: "PUBLIC" },
        baseRepository: { nameWithOwner: repo },
      },
    });
    this.branches.add(`${repo}/${name}`);
  }

  related(item, field, offset = 0) {
    const pairs = field === "relatesTo" ? this.peers : this.dependencies;
    const from = field === "blocking" ? 1 : 0;
    const matches = pairs.filter(pair => pair[from] === item);
    const end = offset + 100;
    return {
      nodes: matches.slice(offset, end).map(pair => ({ id: pair[1 - from].node_id })),
      pageInfo: { hasNextPage: end < matches.length, endCursor: String(end) },
    };
  }

  graph(item) {
    if (!item) return null;
    const children = [...this.parents].filter(([, parent]) => parent === item).map(([child]) => reference(child));
    return {
      ...reference(item), state: item.state.toUpperCase(), body: item.body,
      author: { login: item.user.login.replace(/\[bot\]$/, "") },
      labels: { nodes: item.labels, pageInfo: { hasNextPage: !!item.moreLabels } },
      duplicateOf: item.duplicateOf, parent: this.parents.has(item) ? reference(this.parents.get(item)) : null,
      subIssues: { nodes: children }, relatesTo: this.related(item, "relatesTo"),
      blockedBy: this.related(item, "blockedBy"), blocking: this.related(item, "blocking"),
      linkedBranches: { totalCount: Number(this.linked.has(item)) },
    };
  }

  graphql(query, args, permitted) {
    if (args.repo) assert.ok(permitted.includes(`${args.owner}/${args.repo}`));
    const get = id => {
      const issue = this.issues.get(id);
      assert.ok(permitted.includes(repoOf(issue)));
      return issue;
    };
    if (query.includes("query IssueFields")) {
      const nodes = ["priority", "domain", "size"].map((name, i) => ({
        name, dataType: "SINGLE_SELECT", fullDatabaseId: String(i + 1), options: fields[name].map(name => ({ name })),
      }));
      return { repository: { issueFields: { nodes } } };
    }
    if (query.includes("query RelatedIssues")) {
      const issue = get(args.id);
      const field = query.match(/(relatesTo|blockedBy|blocking)\(first:/)[1];
      return { node: { state: issue.state.toUpperCase(), [field]: this.related(issue, field, Number(args.after)) } };
    }
    if (query.includes("FeedbackEvidence")) {
      const item = this.issues.get(`${args.owner}/${args.repo}#${args.n}`);
      return { repository: { issue: this.graph(item) } };
    }
    if (query.includes("FeedbackSearchEvidence")) return { nodes: args.ids.map(id => this.graph(get(id))) };
    if (query.includes("FeedbackDevelopment")) {
      return { node: { timelineItems: { nodes: this.events.get(args.id) ?? [] } } };
    }
    if (query.includes("FeedbackRef")) {
      assert.match(query, /\bref\(qualifiedName:\$ref\)/);
      const name = args.ref.slice("refs/heads/".length);
      const found = this.branches.has(`${args.owner}/${args.repo}/${name}`);
      return { repository: { ref: found ? { name } : null } };
    }
    if (query.includes("addSubIssue")) {
      const child = get(args.child);
      assert.ok(!this.parents.has(child));
      this.parents.set(child, get(args.parent));
      return {};
    }
    if (query.includes("addRelatesTo")) {
      const first = get(args.issueId);
      const second = get(args.relatedIssueId);
      assert.ok(!this.peers.some(([a, b]) => a === first && b === second));
      this.peers.push([first, second], [second, first]);
      return {};
    }
    if (query.includes("addBlockedBy")) {
      this.dependencies.push([get(args.first), get(args.second)]);
      return {};
    }
    assert.fail(query);
  }

  async rest(path, data, method, repos, write) {
    const url = new URL(`https://api.github.com/${path}`);
    if (url.pathname === "/search/issues") {
      assert.ok(!write);
      assert.deepEqual(repos, allowed);
      this.searches.push(url.searchParams.get("q"));
      return { items: this.results.map(issue => ({
        ...issue, repository_url: `https://api.github.com/repos/${repoOf(issue)}`,
      })) };
    }
    const [, , user, slug, resource, number, suffix] = url.pathname.split("/");
    const repo = `${user}/${slug}`;
    assert.ok(repos.includes(repo));
    assert.equal(resource, "issues");
    if (data) this.writes.push(path);
    if (!number) {
      if (!data) return [...this.issues.values()].reverse().filter(item => repoOf(item) === repo);
      assert.equal(data.status, "Backlog");
      assert.deepEqual(data.assignees, [owner]);
      if (this.onPost) await this.onPost();
      const parent = this.issue(repo, 700, { ...data, status: { name: data.status }, user: { login: bot } });
      if (this.loseParent) {
        this.loseParent = false;
        throw new TriageError("Lost parent response.");
      }
      return parent;
    }
    if (number === "comments") {
      assert.equal(method, "PATCH");
      return Object.assign(this.comments.find(comment => comment.id === Number(suffix)), data);
    }
    const item = this.issues.get(`${repo}#${number}`);
    if (suffix === "comments") {
      if (!data) return this.comments;
      const comment = { id: this.comments.length + 1, user: { login: bot }, ...data };
      this.comments.push(comment);
      return comment;
    }
    if (suffix === "issue-field-values") {
      if (this.failFields) throw new TriageError("Fields unavailable.");
      const current = this.values.get(item);
      for (const field of data?.issue_field_values ?? []) {
        assert.ok(!(field.field_id in current));
        current[field.field_id] = field.value;
      }
      return Object.entries(current).map(([id, value]) => ({ issue_field_id: Number(id), value }));
    }
    if (method === "PATCH") {
      Object.assign(item, data);
      if (data.status) item.status = { name: data.status };
    }
    return item;
  }

  get parentPosts() {
    return this.writes.filter(path => path.endsWith("/issues")).length;
  }
}

function feedbackFixture() {
  const site = new Site();
  const issue = site.feedback();
  issue.title = "I would like Google login please";
  issue.body = issue.body.replace("Display narrow feedback as wrapping text.", "Allow Google login\n\n*Submitted from Chrome 158 on PC*");
  const parent = site.issue(template, 7, { title: "Google sign-in", body: "Support OAuth for the suite." });
  site.results = [parent];
  const decision = { ...plan, type: "Feature", priority: "P0", title: "Support Google sign-in", owner: "product",
    summary: "Allow Google login for existing accounts.", verification: "Sign in with Google." };
  site.model = () => decision;
  return { site, issue, parent, decision };
}

module.exports = { Site, feedbackFixture, repoOf, plan, bot, owner, notoli, macro, mera, template, infra, hub };
