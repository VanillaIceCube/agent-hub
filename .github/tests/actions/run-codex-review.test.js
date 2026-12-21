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
  assert.deepEqual(Object.keys(action.inputs).sort(), ["diagnostics", "gates", "model_key", "reviewer", "upgrade"]);
  assert.equal(action.runs.steps.at(-2).id, "prepare");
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
    assert.equal(!!evidence.security, role === "robo-cop");
    const config = path.resolve(__dirname, "../../../agents/shared/review/config/review.toml");
    assert.deepEqual(fs.readFileSync("review-home/config.toml"), fs.readFileSync(config));
    const prompt = fs.readFileSync("review.md", "utf8");
    const root = path.resolve(__dirname, "../../../agents", role);
    const identity = fs.readFileSync(path.join(root, "system.md"), "utf8").trim();
    const task = fs.readFileSync(path.join(root, "review/prompts/prompt.md"), "utf8").trim();
    assert.ok(prompt.startsWith(identity.replace("{repository}", repo.full_name)));
    assert.ok(prompt.includes(task));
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
