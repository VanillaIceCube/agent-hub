"use strict";

const assert = require("node:assert/strict");
const { generateKeyPairSync, verify } = require("node:crypto");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const YAML = require("yaml");
const { temporaryDirectory } = require("../../../agents/shared/tests/fixtures/temporary-directory");
const { clerkAccess, routeEvent, run } = require("../../actions/triage-issues/triage-issues");
const { runTriage } = require("../../../agents/shared/triage/scripts/triage-runner");
const { simulateOpenCode, response, call } = require("../../../agents/shared/tests/fixtures/responses");
const { TriageError } = require("../../../agents/shared/core/scripts/github");
const { feedbackId } = require("../../../agents/clerk-kent/triage/scripts/issue-access");
const { Site, repoOf, plan, bot, macro, notoli, mera, template, infra, hub } = require("../../../agents/clerk-kent/tests/fixtures/site");

test("the action returns its routing decision without App or model credentials", t => {
  const folder = path.resolve(__dirname, "../../actions/triage-issues");
  const action = YAML.parse(fs.readFileSync(path.join(folder, "action.yml"), "utf8"));
  const [install, step] = action.runs.steps;
  assert.equal(install.if, "inputs.operation == 'triage'");
  assert.equal(install.uses, "./.github/actions/setup-opencode");
  assert.equal(install.with.task, "triage");
  assert.equal(install.env, undefined);
  assert.equal(step.run, 'node "$GITHUB_ACTION_PATH/triage-issues.js"');
  assert.equal(action.outputs.triage.value, "${{ steps.intake.outputs.triage }}");
  assert.equal(step.id, "intake");
  assert.deepEqual(step.env, {
    READ_TOKEN: "${{ inputs.operation == 'triage' && github.token || '' }}",
    OPERATION: "${{ inputs.operation }}",
    GH_TOKEN: "${{ inputs.project_token }}",
    ISSUE_REPOSITORY: "${{ github.repository }}",
    ISSUE_NUMBER: "${{ inputs.issue_number }}",
    ISSUE_APP_ID: "${{ inputs.app_id }}",
    ISSUE_PRIVATE_KEY: "${{ inputs.private_key }}",
    TRIAGE_OPENAI_API_KEY: "${{ inputs.openai_api_key }}",
    OPENAI_PROJECT_ID: "${{ inputs.openai_project_id }}",
    TRIAGE_MODEL: "${{ inputs.model }}",
    TRIAGE_REASONING_EFFORT: "${{ inputs.reasoning_effort }}",
  });
  const dir = temporaryDirectory(t);
  const event = path.join(dir, "event.json");
  const output = path.join(dir, "output");
  const invoke = operation => spawnSync(process.execPath, [path.join(folder, "triage-issues.js")], {
    encoding: "utf8", env: { OPERATION: operation, GITHUB_EVENT_PATH: event, GITHUB_OUTPUT: output },
  });
  for (const [login, expected] of [["contributor", true], ["robocop-security-officer[bot]", false]]) {
    fs.writeFileSync(event, JSON.stringify({ action: "opened", issue: { user: { login }, labels: [] } }));
    fs.writeFileSync(output, "");
    const result = invoke("route");
    assert.equal(result.status, 0, result.stderr);
    assert.equal(fs.readFileSync(output, "utf8"), `triage=${expected}\n`);
  }
  const invalid = invoke("unknown");
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /Expected route or triage/);
});

test("only an authentic new shared parent gets strict board verification without a model call", () => {
  const calls = [];
  const verify = (...args) => calls.push(args);
  const issue = {
    node_id: "I_parent", user: { login: bot }, labels: [],
    body: "Outcome\n\n<!-- feedback-shared-parent-v1:00000000-0000-0000-0000-00000000001c -->",
  };
  assert.equal(routeEvent({ action: "reopened", issue }, verify), false);
  assert.equal(routeEvent({ action: "opened", issue: { ...issue, user: { login: "contributor" } } }, verify), true);
  assert.equal(routeEvent({ action: "opened", issue: { ...issue, body: "Missing marker" } }, verify), false);
  assert.deepEqual(calls, []);
  assert.equal(routeEvent({ action: "opened", issue }, verify), false);
  assert.deepEqual(calls, [["I_parent", { verifyStatus: true }]]);
  assert.throws(() => routeEvent({ action: "opened", issue }, () => { throw new Error("Mismatch"); }), /Mismatch/);
});

test("only public feedback and ordinary reports proceed to classification", () => {
  const site = new Site();
  const route = issue => routeEvent({ action: "opened", issue }, assert.fail);
  const feedback = site.feedback();
  assert.equal(route(feedback), true);
  assert.equal(route({ ...feedback, labels: [{ name: "User-Feedback" }] }), true);
  assert.equal(route({ ...feedback, body: "An unrelated automated issue" }), false);
  assert.equal(route({ ...feedback, user: { id: 365109135, login: "other[bot]" } }), false);
  assert.equal(route(site.issue(macro, 1)), true);
  for (const user of [{ id: 302414617 }, { login: "robocop-security-officer[bot]" }, { id: 365109135 }]) {
    assert.equal(route({ user, labels: [] }), false);
  }
});

function workflowEnv(issue) {
  return {
    ISSUE_REPOSITORY: repoOf(issue),
    ISSUE_NUMBER: String(issue.number),
    TRIAGE_OPENAI_API_KEY: "synthetic",
    OPENAI_PROJECT_ID: "reviewers",
    TRIAGE_MODEL: "fixture-model",
    TRIAGE_REASONING_EFFORT: "high",
  };
}

test("Clerk Kent retries MCP feedback after 15 and 60 seconds without duplicating classification or publication", async () => {
  const site = new Site();
  const issue = site.feedback(notoli, 77);
  const reference = feedbackId(issue);
  issue.body = issue.body.replace("Display narrow feedback", "Submitted via MCP. Display narrow feedback");
  site.model = () => ({ ...plan, owner: "product" });
  site.failFields = true;
  const delays = [];
  site.services.laneFor = () => {
    if (!delays.length) throw new TriageError("Board unavailable.");
    return "Backlog";
  };
  await run(workflowEnv(issue), site.services, delay => {
    delays.push(delay);
    if (delay === 60_000) site.failFields = false;
  });
  await site.run(issue);
  assert.deepEqual(delays, [15_000, 60_000]);
  assert.equal(site.calls[0].body.reasoning.effort, "high");
  assert.equal(site.calls[0].body.model, "fixture-model");
  assert.deepEqual(site.values.get(issue), { 1: "P2", 2: "Backend", 3: "M" });
  assert.match(issue.body, /Submitted via MCP/);
  assert.equal(feedbackId(issue), reference);
  assert.equal(site.calls.length, 1);
  assert.equal(site.issues.size, 1);
});

test("Clerk Kent stops after one exhausted session and reports all 48 turns", async t => {
  const site = new Site();
  const issue = site.feedback(notoli, 77);
  const dir = temporaryDirectory(t);
  const env = {
    ...workflowEnv(issue), GITHUB_REPOSITORY: "VanillaIceCube/notoli",
    RUNNER_TEMP: dir, GITHUB_STEP_SUMMARY: path.join(dir, "summary"),
  };
  let turns = 0;
  const send = (body, credentials, inputs) => runTriage(body, credentials, inputs, {
    run: simulateOpenCode,
    fetch: async (_, options) => {
      const request = JSON.parse(options.body);
      assert.equal(request.text.format.name, "feedback_triage");
      assert.equal(request.max_output_tokens, 4096);
      assert.equal(request.reasoning.effort, "high");
      assert.equal(request.store, false);
      return response(call("read_repository_evidence", { topic: "rules" }, "turn_" + ++turns));
    },
  });
  await assert.rejects(run(env, { ...site.services, send }, assert.fail), /turn limit/);
  assert.equal(turns, 48);
  assert.equal(site.writes.length, 0);
  const usage = fs.readFileSync(env.GITHUB_STEP_SUMMARY, "utf8");
  assert.match(usage, /"role": "clerk-kent"/);
  assert.match(usage, /"requests": 48/);
});

test("Clerk Kent never retries an invalid provider key", async t => {
  const site = new Site();
  const issue = site.feedback(notoli, 77);
  const send = t.mock.fn(async () => { throw Object.assign(new Error("private details"), { code: "invalid_api_key" }); });
  await assert.rejects(run(workflowEnv(issue), { ...site.services, send }, assert.fail), {
    message: "OpenAI API error: invalid_api_key.",
  });
  assert.equal(send.mock.callCount(), 1);
  assert.equal(site.writes.length, 0);
});

test("ordinary issue retries reuse classification without posting a comment", async () => {
  const site = new Site();
  const issue = site.issue(notoli, 77);
  site.model = () => ({ ...plan, owner: "product" });
  site.failFields = true;
  await run(workflowEnv(issue), site.services, delay => {
    assert.equal(delay, 15_000);
    site.failFields = false;
  });
  assert.equal(site.calls.length, 1);
  assert.deepEqual(site.comments, []);
  assert.deepEqual(site.values.get(issue), { 1: "P2", 2: "Backend", 3: "M" });
});

test("invalid dispatch input stops before requesting tokens or touching the board", async () => {
  const site = new Site();
  for (const [repo, number] of [["other/notoli", "77"], [notoli, "-1"], [macro, "1/../../2"], [mera, "0"]]) {
    await assert.rejects(run({ ISSUE_REPOSITORY: repo, ISSUE_NUMBER: number }, site.services, assert.fail), /Invalid intake/);
  }
  assert.equal(site.calls.length + site.scopes.length + site.lanes.length, 0);
});

test("missing source billing settings never fall back to another key or a default project", async () => {
  const site = new Site();
  const issue = site.feedback();
  for (const field of ["OPENAI_PROJECT_ID", "TRIAGE_OPENAI_API_KEY"]) {
    const env = { ...workflowEnv(issue), [field]: "", OPENAI_API_KEY: "another-agent" };
    await assert.rejects(run(env, site.services, assert.fail), /Clerk Kent key and reviewer project/);
  }
  assert.equal(site.calls.length + site.writes.length, 0);
});

test("invalid source responses stop after three attempts", async () => {
  const site = new Site();
  const issue = site.issue(notoli, 77);
  site.rest = () => ({ labels: [{}] });
  const delays = [];
  await assert.rejects(run(workflowEnv(issue), site.services, ms => delays.push(ms)), TriageError);
  assert.equal(site.scopes.length, 3);
  assert.deepEqual(delays, [15_000, 60_000]);
  assert.equal(site.lanes.length + site.writes.length + site.calls.length, 0);
});

for (const repo of [macro, notoli, mera, template, infra, hub]) {
  test(`${repo} pays for classification and cross-repo comparisons using its own project and key`, async () => {
    const site = new Site();
    const issue = site.feedback(repo, 89);
    site.issue(template, 44);
    const env = {
      ...workflowEnv(issue), ISSUE_REPOSITORY: repo.toUpperCase(), OPENAI_PROJECT_ID: `reviewers-${repo}`,
      TRIAGE_OPENAI_API_KEY: `triage-${repo}`, TRIAGE_MODEL: "",
    };
    await run(env, site.services, assert.fail);
    assert.equal(site.calls.length, 2);
    for (const { body, options } of site.calls) {
      assert.equal(body.model, "gpt-6-luna");
      assert.deepEqual(options, { role: "clerk-kent", apiKey: `triage-${repo}`, projectId: `reviewers-${repo}` });
    }
  });
}

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const credentials = { ISSUE_APP_ID: "123", ISSUE_PRIVATE_KEY: privateKey.export({ type: "pkcs8", format: "pem" }) };

test("installation tokens use signed app credentials and scope writes to one public repo or a pair", async t => {
  const access = clerkAccess(credentials);
  const scopes = [];
  let lookups = 0;
  let visibility = "public";
  t.mock.method(global, "fetch", async (url, { body, headers, redirect, signal }) => {
    assert.ok(signal instanceof AbortSignal);
    assert.equal(new Headers(headers).get("x-github-api-version"), "2026-03-10");
    assert.equal(redirect, "error");
    if (url.endsWith("/installation")) {
      lookups++;
      const [header, claims, signature] = headers.Authorization.slice(7).split(".");
      assert.ok(verify("RSA-SHA256", Buffer.from(`${header}.${claims}`), publicKey, Buffer.from(signature, "base64url")));
      const payload = JSON.parse(Buffer.from(claims, "base64url"));
      assert.equal(payload.iss, "123");
      assert.ok(payload.exp > payload.iat && payload.exp - payload.iat <= 600);
      return Response.json({ app_slug: "clerk-kent-bookkeeper", id: 123 });
    }
    if (url.endsWith("/access_tokens")) {
      scopes.push(JSON.parse(body));
      return Response.json({ token: "scoped" });
    }
    assert.equal(headers.Authorization, "Bearer scoped");
    return Response.json({ visibility });
  });

  await assert.rejects(access([], "read"), /scope/);
  await assert.rejects(access([notoli], "admin"), /scope/);
  await assert.rejects(access(["other/notoli"], "write"), /scope/);
  await assert.rejects(access([notoli, macro, template], "write"), /scope/);
  assert.equal(lookups, 0);
  await access([macro, notoli]);
  await access([notoli, macro], "write");
  await access([macro, notoli], "write");
  assert.deepEqual(scopes, ["read", "write"].map(issues => ({ repositories: ["macromapper", "notoli"], permissions: { issues } })));
  assert.equal(lookups, 1);
  visibility = "private";
  await assert.rejects(access([notoli, macro], "write"), /public/);
  await assert.rejects(access([template], "write"), /public/);
  assert.deepEqual(scopes.at(-1), { repositories: ["fullstack-template"], permissions: { issues: "write" } });
});

test("a different GitHub App cannot publish as Clerk Kent", async t => {
  const fetcher = t.mock.method(global, "fetch", async () => Response.json({ app_slug: "other", id: 123 }));
  await assert.rejects(clerkAccess(credentials)([notoli], "write"), /Unexpected GitHub App/);
  assert.equal(fetcher.mock.callCount(), 1);
});

test("token failures preserve throttling and exclude private response details", async t => {
  t.mock.method(global, "fetch", async url => {
    if (url.endsWith("/installation")) return Response.json({ app_slug: "clerk-kent-bookkeeper", id: 123 });
    return Response.json({ message: "private details" }, { status: 403, headers: { "retry-after": "30" } });
  });
  await assert.rejects(clerkAccess(credentials)([notoli], "write"), error =>
    error instanceof TriageError && error.status === 429 && !error.message.includes("private"));
});

test("a retry starts fresh and never reuses an earlier attempt's token", async t => {
  let tokens = 0;
  t.mock.method(global, "fetch", async url => {
    if (url.endsWith("/installation")) return Response.json({ app_slug: "clerk-kent-bookkeeper", id: 123 });
    if (url.endsWith("/access_tokens")) return Response.json({ token: `scoped-${++tokens}` });
    if (url.endsWith("/issues/7")) return Response.json({});
    return Response.json({ visibility: "public" });
  });
  const env = { ...credentials, ISSUE_REPOSITORY: notoli, ISSUE_NUMBER: "7" };
  await assert.rejects(run(env, {}, () => {}), /verify the source issue/);
  assert.equal(tokens, 3);
});
