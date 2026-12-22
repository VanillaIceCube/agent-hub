"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const YAML = require("yaml");
const path = require("node:path");
const { client, repo, pr } = require("../../../agents/shared/tests/fixtures/review");
const prepare = require("../../actions/run-codex-review/run-codex-review");
const { temporaryDirectory } = require("../../../agents/shared/tests/fixtures/temporary-directory");
const { repositories } = require("../../../agents/shared/core/scripts/judeverse");

test("Codex runs last with the pinned read-only configuration", () => {
  const action = YAML.parse(fs.readFileSync(path.join(__dirname, "../../actions/run-codex-review/action.yml"), "utf8"));
  const codex = action.runs.steps.at(-1);
  assert.match(codex.uses, /^openai\/codex-action@[a-f0-9]{40}$/);
  assert.equal(codex.with["output-schema-file"], "agents/shared/review/config/review.schema.json");
  assert.equal(codex.with["permission-profile"], ":read-only");
  assert.equal(codex.with["safety-strategy"], "drop-sudo");
  assert.equal(codex.with["openai-api-key"], "${{ inputs.model_key }}");
  assert.doesNotMatch(JSON.stringify(codex), /github.token|GATES|private_key/);
  assert.deepEqual(Object.keys(action.inputs).sort(), ["diagnostics", "gates", "model_key", "reviewer"]);
  const prepareStep = action.runs.steps.at(-2);
  assert.equal(prepareStep.id, "prepare");
  const metadata = action.runs.steps.find(step => step.id === "dependabot-metadata");
  assert.equal(metadata.if, "github.event.pull_request.user.login == 'dependabot[bot]'");
  assert.equal(metadata["continue-on-error"], true);
  assert.equal(prepareStep.env.METADATA_STATUS, "${{ steps.dependabot-metadata.outcome }}");
  assert.match(prepareStep.env.UPGRADE, /version-update:semver-major.*updated-dependencies-json/);
  assert.match(action.outputs.major.value, /dependabot-metadata.outputs.update-type == 'version-update:semver-major'/);
  assert.equal(action.outputs.eligible.value, "${{ steps.prepare.outputs.eligible }}");
});

for (const [role, name, gates, eligible] of [
  ["obi-wan", "Obi-Wan", {}, true],
  ["lint-eastwood", "Lint Eastwood", { lint_result: "success", test_result: "failure" }, false],
  ["lint-eastwood", "Lint Eastwood", { lint_result: "success", test_result: "success" }, true],
  ["robo-cop", "RoboCop", { codeql_result: "failure" }, false],
]) {
  test(role + " prepares independent evidence with approval eligibility " + eligible, async t => {
    const cwd = process.cwd();
    t.after(() => process.chdir(cwd));
    process.chdir(temporaryDirectory(t));
    const fetches = [];
    const run = client();
    await prepare(run, { REVIEWER: role, GATES: JSON.stringify(gates), RUNNER_TEMP: ".", GITHUB_RUN_ID: "21",
      GITHUB_RUN_ATTEMPT: "2" }, (directory, name, refs) => {
      fetches.push([directory, name, refs]);
      return pr.base.sha;
    });
    assert.equal(run.core.eligible, String(eligible));
    assert.deepEqual(fetches[0], ["subject", "macromapper",
      [pr.base.sha + ":refs/heads/pr-base", pr.head.sha + ":refs/heads/pr-head"]]);
    const evidence = JSON.parse(fs.readFileSync("evidence.json", "utf8"));
    assert.deepEqual(Object.keys(evidence.siblings), repositories.filter(name => name !== "macromapper"));
    assert.equal(evidence.runs.length, 1);
    assert.equal(evidence.runs[0].latestAttempt, 2);
    assert.equal(evidence.runs[0].artifacts[0].status, "expired");
    assert.equal(evidence.security.file, "evidence/security.json");
    assert.equal(evidence.security.codeql_interpretation.approval_eligible, false);
    assert.ok(fs.existsSync(evidence.security.file));
    const config = path.resolve(__dirname, "../../../agents/shared/review/config/review.toml");
    assert.deepEqual(fs.readFileSync("review-home/config.toml"), fs.readFileSync(config));
    const prompt = fs.readFileSync("review.md", "utf8");
    const root = path.resolve(__dirname, "../../../agents", role);
    const identity = fs.readFileSync(path.join(root, "system.md"), "utf8").trim();
    const task = fs.readFileSync(path.join(root, "review/prompts/prompt.md"), "utf8").trim();
    assert.ok(prompt.startsWith(identity.replace("{repository}", repo.full_name)));
    assert.ok(prompt.includes(task));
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

for (const role of ["obi-wan", "lint-eastwood", "robo-cop"]) {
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
    run.github.graphql = async () => ({ __type: { inputFields: [{ name: "expectedHeadOid" }] } });
    await prepare(run, { REVIEWER: role, GATES: "{}", RUNNER_TEMP: ".", METADATA_STATUS: "success",
      UPGRADE: metadata, GITHUB_RUN_ID: "21", GITHUB_RUN_ATTEMPT: "2" }, () => pr.base.sha);
    const { majorUpgrade, autoMerge, security } = JSON.parse(fs.readFileSync("evidence.json", "utf8"));
    assert.deepEqual(autoMerge.rule_types, ["required_status_checks"]);
    assert.equal(security.file, "evidence/security.json");
    assert.deepEqual(majorUpgrade, JSON.parse(fs.readFileSync("upstream-major-upgrade-evidence.json", "utf8")));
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
      GATES: JSON.stringify({ lint_result: "success", test_result: "success" }),
      GITHUB_RUN_ID: "21", GITHUB_RUN_ATTEMPT: "2" }, () => pr.base.sha);
    if (role === "obi-wan") {
      await assert.rejects(review, /dependency or auto-merge evidence/);
      assert.equal(run.core.eligible, undefined);
      return;
    }
    await review;
    const evidence = JSON.parse(fs.readFileSync("evidence.json", "utf8"));
    assert.equal(evidence.majorUpgrade.status, "unavailable");
    assert.equal(evidence.eligible, role === "lint-eastwood");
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
  for (const role of ["obi-wan", "lint-eastwood", "robo-cop"]) {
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
      RUNNER_TEMP: ".", GITHUB_RUN_ID: "21", GITHUB_RUN_ATTEMPT: "2" }, () => pr.base.sha);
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
  assert.deepEqual(snapshots[0], snapshots[1]);
  assert.deepEqual(snapshots[0], snapshots[2]);
});
