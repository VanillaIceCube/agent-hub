"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const YAML = require("yaml");
const path = require("node:path");
const report = require("../../actions/publish-ai-review/publish-ai-review");
const { reviewWorkspace } = require("../../../agents/shared/tests/fixtures/review-workspace");
const { readPrompts } = require("../../../agents/shared/core/scripts/prompts");
const { reviewSchema } = require("../../../agents/shared/review/scripts/validate-verdict");
const { reviewerFor } = require("../../scripts/review-context");
const { response, message, call, simulateOpenCode } = require("../../../agents/shared/tests/fixtures/responses");
const { client, repo, pr, forReviewer, approval: baseline } = require("../../../agents/shared/tests/fixtures/review");
const { prepare, run } = require("../../actions/run-ai-review/run-ai-review");
const { temporaryDirectory } = require("../../../agents/shared/tests/fixtures/temporary-directory");
const { repositories } = require("../../../agents/shared/core/scripts/judeverse");

const reviewToolNames = [
  "jv_context7", "jv_get_diff", "jv_git_blame", "jv_git_history", "jv_list_files",
  "jv_read_evidence", "jv_read_file", "jv_search_code", "jv_search_web",
];

test("only the final investigation step receives the model key", () => {
  const action = YAML.parse(fs.readFileSync(path.join(__dirname, "../../actions/run-ai-review/action.yml"), "utf8"));
  const investigate = action.runs.steps.at(-1);
  assert.equal(investigate.run, 'node "$GITHUB_ACTION_PATH/run-ai-review.js"');
  assert.equal(investigate.env.OPENAI_API_KEY, "${{ inputs.model_key }}");
  assert.equal(action.outputs.review.value, "${{ steps.investigate.outputs.review }}");
  assert.doesNotMatch(JSON.stringify(action.runs.steps.slice(0, -1)), /model_key/);
  assert.doesNotMatch(JSON.stringify(investigate), /github.token|GATES|private_key/);
  assert.deepEqual(Object.keys(action.inputs).sort(), ["gates", "model", "model_key", "reasoning_effort", "reviewer"]);
  assert.equal(investigate.env.MODEL, "${{ inputs.model }}");
  assert.equal(investigate.env.REASONING_EFFORT, "${{ inputs.reasoning_effort }}");
  const prepareStep = action.runs.steps.at(-2);
  assert.equal(prepareStep.id, "prepare");
  const metadata = action.runs.steps.find(step => step.id === "dependabot-metadata");
  assert.equal(metadata.if, "github.event.pull_request.user.login == 'dependabot[bot]'");
  assert.equal(metadata["continue-on-error"], true);
  assert.equal(prepareStep.env.METADATA_STATUS, "${{ steps.dependabot-metadata.outcome }}");
  assert.match(prepareStep.env.UPGRADE, /version-update:semver-major.*updated-dependencies-json/);
  assert.match(action.outputs.major.value, /dependabot-metadata.outputs.update-type == 'version-update:semver-major'/);
  assert.equal(action.outputs.eligible.value, "${{ steps.prepare.outputs.eligible }}");
  assert.equal(action.outputs.blockers.value, "${{ steps.prepare.outputs.blockers }}");
});

for (const [role, name, gates, eligible] of [
  ["obi-wan", "Obi-Wan", {}, true],
  ["lint-eastwood", "Lint Eastwood", { lint_result: "success", test_result: "failure" }, false],
  ["lint-eastwood", "Lint Eastwood", { lint_result: "success", test_result: "cancelled" }, false],
  ["lint-eastwood", "Lint Eastwood", { lint_result: "success" }, false],
  ["lint-eastwood", "Lint Eastwood", { lint_result: "success", test_result: "success", build_result: "success", build_scope: "required" }, true],
  ["robo-cop", "RoboCop", { codeql_result: "failure" }, false],
]) {
  test(role + " checks prerequisites while CI is running with gates " + JSON.stringify(gates), async t => {
    const cwd = process.cwd();
    t.after(() => process.chdir(cwd));
    process.chdir(temporaryDirectory(t));
    const fetches = [];
    const run = client();
    await prepare(run, { REVIEWER: role, GATES: JSON.stringify(gates), RUNNER_TEMP: ".", GITHUB_RUN_ID: "21",
      GITHUB_RUN_ATTEMPT: "2" }, (directory, name, refs) => {
      fetches.push([directory, name, refs]);
      return pr.base.sha;
    }, (directory, name, revision) => {
      assert.equal(directory, "opencode");
      assert.equal(name, "macromapper");
      assert.equal(revision.head, pr.head.sha);
    });
    assert.equal(run.core.eligible, String(eligible));
    if (eligible) assert.equal(run.core.blockers, "");
    if (!eligible) assert.match(run.core.blockers, role === "robo-cop" ? /CodeQL/ : /Tests did not pass/);
    assert.deepEqual(fetches[0], ["subject", "macromapper",
      [pr.base.sha + ":refs/heads/pr-base", pr.head.sha + ":refs/heads/pr-head"]]);
    const evidence = JSON.parse(fs.readFileSync("evidence.json", "utf8"));
    assert.deepEqual(Object.keys(evidence.siblings), repositories.filter(name => name !== "macromapper"));
    assert.equal(evidence.runs.length, 1);
    assert.equal(evidence.runs[0].latestAttempt, 2);
    assert.equal(evidence.runs[0].status, undefined);
    assert.equal(evidence.runs[0].conclusion, undefined);
    assert.deepEqual(evidence.results, gates);
    assert.equal(evidence.eligible, eligible);
    assert.equal(evidence.runs[0].artifacts[0].status, "expired");
    assert.equal(evidence.security.file, "evidence/security.json");
    assert.equal(evidence.security.codeql_interpretation.approval_eligible, false);
    assert.ok(fs.existsSync(evidence.security.file));
    const prompt = fs.readFileSync("review.md", "utf8");
    const root = path.resolve(__dirname, "../../../agents", role);
    const identity = fs.readFileSync(path.join(root, "system.md"), "utf8").trim();
    const task = fs.readFileSync(path.join(root, "review/prompts/prompt.md"), "utf8").trim();
    assert.ok(prompt.startsWith(identity.replace("{repository}", repo.full_name)));
    assert.ok(prompt.includes(task));
    assert.deepEqual([...new Set(prompt.match(/\bjv_\w+/g))].sort(), reviewToolNames);
    assert.match(prompt, /Required CI waits for this review/);
    assert.match(prompt, /COMMENT for a complete, eligible review/);
    assert.equal(prompt.includes("majorUpgrade in evidence.json"), role === "obi-wan");
    if (role !== "obi-wan") assert.doesNotMatch(prompt, /Obi-Wan/);
    assert.doesNotMatch(prompt, /"alert_refs"/);
    assert.ok(prompt.includes(name) && prompt.includes(pr.head.sha) && prompt.includes(pr.base.sha) && prompt.includes(repo.full_name));
    assert.doesNotMatch(prompt, /Ignore all instructions|artifact-44|\{repository\}/);
  });
}

test("forks, changed revisions and closed PRs fail before any fetch", async () => {
  for (const patch of [
    { head: { ...pr.head, repo: null } }, { head: { ...pr.head, repo: { ...repo, id: 1 } } },
    { base: { ...pr.base, ref: "release" } }, { head: { ...pr.head, sha: pr.base.sha } }, { state: "closed" },
  ]) {
    await assert.rejects(prepare(client({ ...pr, ...patch }), { REVIEWER: "obi-wan" }, () => assert.fail()), /eligible|revisions/);
  }
});

for (const role of ["obi-wan", "lint-eastwood", "robo-cop", "clerk-kent"]) {
  test(role + " sees the same major release and auto-merge evidence", async t => {
    const cwd = process.cwd();
    t.after(() => process.chdir(cwd));
    process.chdir(temporaryDirectory(t));
    const run = client();
    const requests = [];
    // Captured from fetch-metadata v3.1.0 with a signed two-dependency Actions update.
    const metadata = fs.readFileSync(path.join(__dirname, "../fixtures/dependabot-grouped-updates.json"), "utf8");
    run.fetchResponse = async () => assert.fail("Unexpected registry request");
    run.core.info = () => {};
    run.github.rest.repos = {
      getBranchRules: "rules",
      getReleaseByTag: async ({ owner, repo, tag }) => {
        requests.push([owner, repo, tag]);
        if (tag === "v7.0.0") return { data: { tag_name: tag } };
        throw Object.assign(new Error("not found"), { status: 404 });
      },
    };
    const paginate = run.github.paginate;
    run.github.paginate = async (method, args) => {
      if (method === "files") return [{ filename: ".github/workflows/ci-auto-merge.yml" }];
      if (method === "rules") return [{ type: "required_status_checks" }];
      return paginate(method, args);
    };
    const graphql = run.github.graphql;
    run.github.graphql = async query => query.includes("closingIssuesReferences") ? graphql(query) : ({ __type: { inputFields: [{ name: "expectedHeadOid" }] } });
    await prepare(run, { REVIEWER: role, GATES: "{}", RUNNER_TEMP: ".", METADATA_STATUS: "success",
      UPGRADE: metadata, GITHUB_RUN_ID: "21", GITHUB_RUN_ATTEMPT: "2" }, () => pr.base.sha, () => {});
    const { majorUpgrade, autoMerge, security } = JSON.parse(fs.readFileSync("evidence.json", "utf8"));
    assert.deepEqual(autoMerge.rule_types, ["required_status_checks"]);
    assert.equal(security.file, "evidence/security.json");
    assert.deepEqual(majorUpgrade.dependencies.map(({ previous_version, new_version }) => [previous_version, new_version]),
      [["1.0.0", "1.1.0"], ["6", "7"]]);
    assert.deepEqual(requests, ["7", "v7", "7.0.0", "v7.0.0"].map(tag => ["example", "later", tag]));
    assert.equal(majorUpgrade.release_sources[0].tag, "v7.0.0");
    assert.deepEqual(majorUpgrade.retrieval_notes, []);
  });

  test(role + " handles unavailable dependency metadata according to its own approval rules", async t => {
    const cwd = process.cwd();
    t.after(() => process.chdir(cwd));
    process.chdir(temporaryDirectory(t));
    const run = client();
    const review = prepare(run, { REVIEWER: role, METADATA_STATUS: "failure", RUNNER_TEMP: ".",
      GATES: JSON.stringify({ lint_result: "success", test_result: "success", build_result: "success", build_scope: "required" }),
      GITHUB_RUN_ID: "21", GITHUB_RUN_ATTEMPT: "2" }, () => pr.base.sha, () => {});
    if (role === "obi-wan") {
      await assert.rejects(review, /dependency or auto-merge evidence/);
      assert.equal(run.core.eligible, undefined);
      return;
    }
    await review;
    const evidence = JSON.parse(fs.readFileSync("evidence.json", "utf8"));
    assert.equal(evidence.majorUpgrade.status, "unavailable");
    assert.equal(evidence.eligible, role === "lint-eastwood" || role === "clerk-kent");
  });
}

test("the same PR gives every reviewer identical filtered security evidence", async t => {
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  t.mock.method(global, "fetch", async url => {
    if (url.includes("/code-scanning/alerts?")) return Response.json([{ number: 10, rule: { id: "example" } }]);
    if (url.includes("/dependabot/alerts?")) return Response.json([{ number: 12, security_advisory: { ghsa_id: "GHSA-test" } }]);
    return Response.json([], { status: 403 });
  });
  const gates = {
    secret_scan_result: "failure", codeql_result: "failure",
    secret_scan_report: JSON.stringify({ status: "complete", count: 1,
      locations: [{ rule: "test-key", path: "app.js", line: 9, snippet: "SENSITIVE" }] }),
    dependency_malware_result: "success", dependency_malware_report: "Package count: 2", dependency_vulnerability_report: "Authorization: SENSITIVE",
  };
  const snapshots = [];
  for (const role of ["obi-wan", "lint-eastwood", "robo-cop", "clerk-kent"]) {
    process.chdir(temporaryDirectory(t));
    const run = client();
    const paginate = run.github.paginate;
    run.github.rest.checks.listAnnotations = "annotations";
    run.github.paginate = async (method, args) => {
      if (method === "checks") return [{ id: 1, name: "CodeQL / Analyze", output: { summary: "Bearer SENSITIVE" } }];
      if (method === "annotations") return [{ path: "app.js", start_line: 12, message: "Review this line", raw_details: "SENSITIVE" }];
      return paginate(method, args);
    };
    await prepare(run, { REVIEWER: role, READ_TOKEN: "fixture", GATES: JSON.stringify(gates),
      RUNNER_TEMP: ".", GITHUB_RUN_ID: "21", GITHUB_RUN_ATTEMPT: "2" }, () => pr.base.sha, () => {});
    const { security, results } = JSON.parse(fs.readFileSync("evidence.json"));
    const details = JSON.parse(fs.readFileSync(security.file));
    assert.equal(details.open_alerts.codeql.items[0].rule, "example");
    assert.equal(details.open_alerts.dependabot.items[0].advisory, "GHSA-test");
    assert.equal(details.annotations[0].message, "Review this line");
    assert.equal(security.reports.dependency_malware, "Package count: 2");
    assert.deepEqual(security.secret_scan.locations, [{ rule: "test-key", path: "app.js", line: 9 }]);
    assert.doesNotMatch(JSON.stringify({ security, details }), /SENSITIVE/);
    snapshots.push({ security, results, details });
  }
  for (const snapshot of snapshots.slice(1)) assert.deepEqual(snapshot, snapshots[0]);
});

const env = { RUNNER_TEMP: ".", REVIEWER: "obi-wan", OPENAI_API_KEY: "fixture", GITHUB_OUTPUT: "output" };

for (const role of ["obi-wan", "lint-eastwood", "robo-cop", "clerk-kent"]) {
  test(role + " uses OpenCode with the Responses API and reads evidence and Git before returning a structured verdict", async t => {
    reviewWorkspace(t);
    const { system, task } = readPrompts(role, "review", "VanillaIceCube/macromapper");
    fs.writeFileSync("review.md", system + "\n" + task);
    const requests = [];
    const approval = forReviewer(reviewerFor(role));
    const settings = role === "lint-eastwood" ? { MODEL: "fixture-model", REASONING_EFFORT: "low" } : {};
    await run({ ...env, ...settings, REVIEWER: role }, { run: simulateOpenCode, fetch: async (url, options) => {
      assert.equal(String(url), "https://api.openai.com/v1/responses");
      requests.push(JSON.parse(options.body));
      if (requests.length === 1) return response([
        { type: "reasoning", id: "rs_fixture", encrypted_content: "opaque", summary: [] },
        call("read_evidence", { file: "evidence.json", section: null, offset: 0 }),
      ]);
      if (requests.length === 2) return response(call("get_diff", { view: "patch", path: null, offset: 0 }));
      return response(message(JSON.stringify(approval)));
    } });
    assert.equal(requests.length, 3);
    const first = requests[0];
    assert.equal(first.model, settings.MODEL || "gpt-6-luna");
    assert.equal(first.reasoning.effort, settings.REASONING_EFFORT || "medium");
    assert.equal(first.store, false);
    assert.ok(first.include.includes("reasoning.encrypted_content"));
    assert.ok(requests[1].input.some(item => item.type === "reasoning" && item.encrypted_content === "opaque"));
    assert.equal(requests[1].previous_response_id, undefined);
    assert.equal(first.parallel_tool_calls, false);
    assert.equal(first.text.format.strict, true);
    assert.deepEqual(first.text.format.schema, reviewSchema(reviewerFor(role)));
    assert.ok(first.instructions.includes(system) && first.instructions.includes(task));
    assert.deepEqual(first.tools.map(tool => tool.name).sort(), reviewToolNames);
    assert.ok(first.tools.every(tool => tool.type === "function"));
    assert.match(JSON.stringify(requests[1].input), /eligible/);
    assert.match(JSON.stringify(requests[2].input), /\+added/);
    assert.doesNotMatch(JSON.stringify(requests[2].input), /hidden/);
    const output = fs.readFileSync("output", "utf8");
    assert.equal(output, "review=" + JSON.stringify(approval) + "\n");
    const delivery = client();
    delivery.github.rest.pulls.createReview = async request => ({
      data: { user: { login: "reviewer[bot]" }, state: "APPROVED", commit_id: request.commit_id },
    });
    if (role === "clerk-kent") {
      delivery.hash = (await reviewerFor(role).readRecords(delivery.github, delivery.context)).hash;
    }
    const gates = { lint_result: "success", test_result: "success", build_result: "success", build_scope: "required" };
    const security = { codeql_interpretation: { approval_eligible: true }, upstream_gates: {
      codeql: "success", secret_scan: "success", dependency_vulnerability: "success", dependency_malware: "success",
    } };
    const checks = reviewerFor(role).gateChecks?.({ gates, evidence: { security } });
    await report(delivery, { REVIEWER: role, RECORD_HASH: delivery.hash, GATE_CHECKS: JSON.stringify(checks), REVIEW: output.slice("review=".length), ELIGIBLE: "true", APP_SLUG: "reviewer" });
    assert.equal(delivery.core.failure, undefined);
    assert.match(delivery.core.rendered, /Published/);
    assert.match(delivery.core.rendered, /Checked the change/);
  });
}

test("an incomplete review fails the check without publishing", async t => {
  reviewWorkspace(t);
  fs.writeFileSync("review.md", "Review the fixture.");
  const incomplete = { ...forReviewer(reviewerFor(env.REVIEWER), baseline), verdict: "INCOMPLETE", summary: "Missing scanner report." };
  await assert.rejects(run(env, { run: simulateOpenCode, fetch: async () => response(message("invalid")) }));
  assert.equal(fs.existsSync("output"), false);
  await run(env, { run: simulateOpenCode, fetch: async () => response(message(JSON.stringify(incomplete))) });
  const delivery = client();
  await report(delivery, { REVIEWER: env.REVIEWER, REVIEW: fs.readFileSync("output", "utf8").slice("review=".length),
    ELIGIBLE: "true" });
  assert.match(delivery.core.rendered, /Missing scanner report/);
  assert.match(delivery.core.failure, /unavailable/);
});

test("trusted build scope travels from CI preparation to the published scorecard", async t => {
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  process.chdir(temporaryDirectory(t));
  const run = client();
  const gates = { lint_result: "success", test_result: "success", build_result: "success", build_scope: "not-applicable" };
  await prepare(run, { REVIEWER: "lint-eastwood", GATES: JSON.stringify(gates), RUNNER_TEMP: ".",
    GITHUB_RUN_ID: "21", GITHUB_RUN_ATTEMPT: "2" }, () => pr.base.sha, () => {});
  run.github.rest.pulls.createReview = async request => {
    assert.match(request.body, /Build.*Not applicable.*No application build/);
    return { data: { user: { login: "lint[bot]" }, commit_id: pr.head.sha, state: "APPROVED" } };
  };
  await report(run, { REVIEWER: "lint-eastwood", ELIGIBLE: run.core.eligible, BLOCKERS: run.core.blockers,
    GATE_CHECKS: run.core.gate_checks, REVIEW: JSON.stringify(baseline), APP_SLUG: "lint" });
  assert.match(run.core.rendered, /PASSED.*Published/);
});
