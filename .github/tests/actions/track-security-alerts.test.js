"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { temporaryDirectory } = require("../../../agents/shared/tests/fixtures/temporary-directory");
const {
  writeSource,
  reconcile,
} = require("../../actions/track-security-alerts/track-security-alerts");

const { restoreGroups } = require("../../../agents/robo-cop/triage/scripts/alert-groups");

const feeds = ["codeql", "vulnerability", "malware"];
const reader = { FEED: "codeql", ROBOCOP_TOKEN: "fixture-reader" };

const fields = [
  { name: 'Domain', fullDatabaseId: 1, dataType: 'SINGLE_SELECT', options: ['Frontend', 'Backend', 'Cloud'].map(name => ({ name })) },
  { name: 'Priority', fullDatabaseId: 2, dataType: 'SINGLE_SELECT', options: ['P0', 'P1', 'P2'].map(name => ({ name })) },
  { name: 'Size', fullDatabaseId: 3, dataType: 'SINGLE_SELECT', options: [{ name: 'M' }] },
];
const issueTypes = { nodes: [{ name: 'Bug' }] };

test('native schema validation fails before reading any alert feed', async () => {
  for (const name of ['Bug', 'Domain', 'Priority', 'Size']) {
    const repository = {
      issueTypes: name === 'Bug' ? { nodes: [] } : issueTypes,
      issueFields: { nodes: fields.filter(field => field.name !== name) },
    };
    const github = {
      graphql: async () => ({ repository }),
      paginate: () => assert.fail('must validate fields before reading alerts'),
    };
    await assert.rejects(writeSource({ github, context: { repo: {} } }, reader), new RegExp(name));
  }
});

test("RoboCop checks required field options before reading a feed", async () => {
  const nodes = fields.map(field => field.name === "Priority"
    ? { ...field, options: field.options.filter(option => option.name !== "P0") }
    : field);
  const github = {
    graphql: async () => ({ repository: { issueTypes, issueFields: { nodes } } }),
    paginate: () => assert.fail("must validate options before reading alerts"),
  };
  await assert.rejects(writeSource({ github, context: { repo: {} } }, reader), /Priority/);
});

async function runFeed(t, feed, { empty = false, severity = "medium", publish = true } = {}) {
  const dir = temporaryDirectory(t);
  const env = { ...reader, OPERATION: "reconcile", FEED: feed, RUNNER_TEMP: dir, PUBLISH: String(publish) };
  const messages = [];
  const outputs = {};
  const issues = [];
  const fieldWrites = [];
  let fetches = 0;

  const core = {
    info: message => messages.push(message),
    warning: message => messages.push(message),
    setOutput(key, value) { outputs[key] = value; },
  };
  const sourceAlert = feed === "codeql"
    ? { number: 1, html_url: "https://example.test/alert/1",
        rule: { id: "fixture", severity: "warning" },
        most_recent_instance: { location: { path: "backend/synthetic.py" } } }
    : { number: 1, html_url: "https://github.com/owner/repo/security/dependabot/1",
        security_advisory: { ghsa_id: "GHSA-fixture", severity, summary: "Authoritative advisory" },
        dependency: { package: { name: "fixture", ecosystem: "npm" }, manifest_path: "frontend/package.json" } };
  const github = {
    graphql: async () => ({ repository: { issueFields: { nodes: fields }, issueTypes } }),
    rest: {
      codeScanning: { listAlertsForRepo: "codeql" },
      dependabot: { listAlertsForRepo: "dependabot" },
      issues: {
        listForRepo: "issues",
        async create(request) {
          assert.equal(Object.hasOwn(request, "labels"), false);
          const issue = { ...request, number: 1, node_id: "ISSUE_1",
            assignees: request.assignees.map(login => ({ login })) };
          issues.push(issue);
          return { data: issue };
        },
        addAssignees: () => assert.fail("the issue is assigned at creation"),
        update: () => assert.fail("a fresh issue needs no update"),
      },
    },
    async paginate(endpoint) {
      if (endpoint === "issues") return issues;
      assert.equal(endpoint, feed === "codeql" ? "codeql" : "dependabot");
      fetches++;
      return empty ? [] : [sourceAlert];
    },
    async request(route, args) {
      if (route === "GET /advisories/{ghsa_id}") {
        return { data: { ghsa_id: args.ghsa_id, type: "malware" } };
      }
      if (route.startsWith("GET ") && route.endsWith("issue-field-values")) {
        return { data: fieldWrites.map(({ field_id, value }) => ({ issue_field_id: field_id, value })) };
      }
      assert.match(route, /^POST .*issue-field-values$/);
      fieldWrites.push(...args.issue_field_values);
      return { data: [] };
    },
  };
  const action = { github, context: { repo: { owner: "VanillaIceCube", repo: "agent-hub" } }, core };
  if (!empty) {
    const plan = { groups: [[1]] };
    const { main } = require("../../scripts/triage-task");
    const previous = process.cwd();
    try {
      process.chdir(dir);
      Object.assign(env, { GITHUB_OUTPUT: path.join(dir, "outputs"), GITHUB_REPOSITORY: "VanillaIceCube/agent-hub",
        GITHUB_REPOSITORY_ID: "1474964210", IMPLEMENTATION: "a".repeat(40), GITHUB_RUN_ID: "4",
        GITHUB_RUN_ATTEMPT: "1", ROLE: "alerts" });
      await writeSource(action, { ...env, OPERATION: "prepare" });
      const { evidence } = JSON.parse(fs.readFileSync("task.json"));
      assert.doesNotMatch(JSON.stringify(evidence), /fixture|http|synthetic|advisory|dependabot|code-scanning/);
      assert.throws(() => restoreGroups({ feed, alerts: [] }, { evidence, plan }), /inventory changed/);
      env.TASK_DIGEST = fs.readFileSync(env.GITHUB_OUTPUT, "utf8").trim().split("=")[1];
      fs.mkdirSync("evidence");
      fs.mkdirSync("candidate");
      fs.renameSync("task.json", "evidence/task.json");
      await main("submit", { INPUT_CANDIDATE: JSON.stringify(plan) });
      fs.renameSync("decision.json", "candidate/decision.json");
      await writeSource(action, env);
    } finally { process.chdir(previous); }
  } else await writeSource(action, env);
  await reconcile(action, env);
  assert.equal(fetches, empty ? 1 : 2);
  const published = !empty && publish;
  assert.equal(issues.length, published ? 1 : 0);
  assert.equal(fieldWrites.length, published ? 3 : 0);
  if (published) {
    assert.equal(outputs["sister-repositories"], "agent-hub,fullstack-template,infrastructure,macromapper,mera-mera-no-mi-chest,notoli");
    assert.equal(fieldWrites.find(field => field.field_id === 1).value, feed === "codeql" ? "Backend" : "Frontend");
    assert.equal(issues[0].type, "Bug");
    assert.equal(issues[0].status, "Backlog");
  } else {
    assert.equal(outputs["sister-repositories"], undefined);
  }
  const expected = publish ? /Created issue #1/ : /Preview .*1 issue\(s\) to create/;
  assert.match(messages.join("\n"), empty ? /No open .* alerts or managed issues to reconcile/ : expected);
}

test("invalid credentials or feed fail before any GitHub request", async () => {
  for (const overrides of [{ ROBOCOP_TOKEN: "" }, { FEED: "other" }]) {
    const github = { graphql: () => assert.fail("unexpected API request") };
    await assert.rejects(writeSource({ github, context: { repo: {} } }, { ...reader, ...overrides }),
      /Missing RoboCop|Unsupported (alert|reviewer)|Invalid reviewer/);
  }
});

for (const feed of feeds) {
  test(`${feed}: an empty feed requires no provider or issue writes`, t => runFeed(t, feed, { empty: true }));
  test(`${feed}: a preview never requests sister credentials`, t => runFeed(t, feed, { publish: false }));
  test(`${feed}: an alert becomes a Backlog issue with native fields`, t => runFeed(t, feed));
}
for (const severity of ["high", "critical"]) {
  test(`vulnerability: ${severity} alerts reach issue reconciliation`, t =>
    runFeed(t, "vulnerability", { severity }));
}
