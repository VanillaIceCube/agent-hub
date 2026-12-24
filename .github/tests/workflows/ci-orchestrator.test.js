"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const YAML = require("yaml");

const workflow = YAML.parse(fs.readFileSync(path.join(__dirname, "../../workflows/ci-orchestrator.yml"), "utf8"));

test("Required CI waits for all gates and restricts reviewer credentials to same-repo PRs", () => {
  assert.equal(workflow.name, "CI · Orchestrator");
  const { jobs } = workflow;
  const gates = ["lints", "tests", "build", "codeql", "secrets", "dependency-vulnerability", "dependency-malware"];
  for (const [id, file] of [["lints", "gate-lint"], ["tests", "gate-test"], ["build", "gate-build"]]) {
    assert.equal(jobs[id].uses, "VanillaIceCube/infrastructure/.github/workflows/" + file + ".yml@main");
    assert.deepEqual(jobs[id].with, { application: false });
  }
  assert.equal(jobs.result.name, "Required CI");
  assert.equal(jobs.result.if, "always()");
  assert.deepEqual(jobs.result.permissions, {});
  const reviewers = ["code-review", "build-review", "security-review", "bookkeeping-review"];
  assert.equal(jobs["bookkeeping-review"].secrets.CLERK_KENT_OPENAI_API_KEY, "${{ secrets.CLERK_KENT_REVIEW_OPENAI_API_KEY }}");
  assert.equal(jobs["security-review"].secrets.ROBOCOP_OPENAI_API_KEY, "${{ secrets.ROBOCOP_OPENAI_API_KEY }}");
  assert.deepEqual([...jobs.result.needs].sort(), [...gates, ...reviewers].sort());
  assert.equal(jobs.result.steps[0].env.REVIEW_RESULT,
    "${{ vars.AGENT_HUB_PR_REVIEW_ENABLED == 'true' && github.event.pull_request.head.repo.full_name == github.repository && 'success' || 'skipped' }}");
  for (const id of reviewers) {
    const job = jobs[id];
    assert.deepEqual([...job.needs].sort(), [...gates].sort());
    assert.deepEqual(job.with, jobs["code-review"].with);
    assert.equal(job.with.lint_result, "${{ needs.lints.result }}");
    assert.equal(job.with.test_result, "${{ needs.tests.result }}");
    assert.equal(job.with.dependency_vulnerability_result, "${{ needs.dependency-vulnerability.result }}");
    assert.equal(job.with.dependency_vulnerability_report, "${{ needs.dependency-vulnerability.outputs.vulnerability_report }}");
    assert.deepEqual(job.permissions, jobs["code-review"].permissions);
    assert.equal(job.permissions.actions, "read");
    assert.equal(job.permissions["security-events"], "read");
    assert.equal(job.permissions["vulnerability-alerts"], "read");
    assert.equal(job.if, "${{ !cancelled() && vars.AGENT_HUB_PR_REVIEW_ENABLED == 'true' && github.event.pull_request.head.repo.full_name == github.repository }}");
    assert.equal(job.with.publish, true);
    assert.equal(Object.keys(job.secrets).filter(key => key.endsWith("_OPENAI_API_KEY")).length, 1);
  }
});

test("all reviewers keep separate credentials and run trusted code before and after the investigation", () => {
  for (const kind of ["code", "build", "security", "bookkeeping"]) {
    const caller = workflow.jobs[kind + "-review"];
    assert.equal(caller.with.lint_evidence, undefined);
    assert.equal(caller.with.test_evidence, undefined);
    assert.equal(caller.uses, "VanillaIceCube/agent-hub/.github/workflows/review-" + kind + ".yml@main");
    const flow = YAML.parse(fs.readFileSync(path.join(__dirname, "../../workflows/review-" + kind + ".yml"), "utf8"));
    assert.deepEqual(flow.permissions, caller.permissions);
    assert.deepEqual(Object.keys(flow.on.workflow_call.inputs).sort(), Object.keys(caller.with).sort());
    assert.deepEqual(Object.keys(flow.on), ["workflow_call"]);
    assert.equal(flow.on.workflow_call.inputs.publish.default, false);
    const { investigate, review } = flow.jobs;
    for (const [key, permission] of Object.entries(flow.permissions)) {
      assert.equal(permission, "read");
      assert.equal(caller.permissions[key], permission);
    }
    for (const job of [investigate, review]) {
      assert.ok(job.if.includes("inputs.publish &&"));
      assert.match(job.if, /github.event.pull_request.head.repo.full_name == github.repository/);
      const checkout = job.steps.find(step => step.uses?.startsWith("actions/checkout@"));
      assert.equal(checkout.with.repository, "${{ job.workflow_repository }}");
      assert.equal(checkout.with.ref, "${{ job.workflow_sha }}");
      assert.equal(checkout.with["persist-credentials"], false);
    }
    assert.equal(investigate.steps.at(-1).uses, "./.github/actions/run-ai-review");
    assert.equal(investigate.steps.at(-1).id, "investigate");
    assert.equal(investigate.outputs.review, "${{ steps.investigate.outputs.review }}");
    assert.equal(investigate.outputs.eligible, "${{ steps.investigate.outputs.eligible }}");
    assert.equal(investigate.outputs.blockers, "${{ steps.investigate.outputs.blockers }}");
    assert.equal(investigate.steps.at(-1).with.gates, "${{ toJSON(inputs) }}");
    const inputs = ["gates", "model", "model_key", "reasoning_effort", "reviewer"];
    assert.equal(investigate.steps.at(-1).with.model, "${{ vars.AGENT_HUB_PR_REVIEW_MODEL }}");
    assert.equal(investigate.steps.at(-1).with.reasoning_effort, "${{ vars.AGENT_HUB_PR_REVIEW_REASONING_EFFORT }}");
    assert.equal(flow.permissions["security-events"], "read");
    assert.deepEqual(Object.keys(investigate.steps.at(-1).with).sort(), inputs);
    assert.doesNotMatch(JSON.stringify(investigate), /PRIVATE_KEY|prior-ai|write-review-context/);
    assert.equal(review.needs, "investigate");
    assert.equal(review.steps[0].run, "exit 1");
    assert.match(review.steps[0].if, /result != 'success'/);
    assert.deepEqual(review.permissions, { contents: "read", "pull-requests": "read" });
    const publish = review.steps.at(-1);
    assert.equal(publish.uses, "./.github/actions/publish-ai-review");
    assert.equal(publish.with.eligible, "${{ needs.investigate.outputs.eligible }}");
    assert.equal(publish.with.blockers, "${{ needs.investigate.outputs.blockers }}");
    if (kind === "build" || kind === "security") {
      assert.equal(investigate.outputs.gate_checks, "${{ steps.investigate.outputs.gate_checks }}");
      assert.equal(publish.with.gate_checks, "${{ needs.investigate.outputs.gate_checks }}");
    }
    assert.equal(publish.with.review, "${{ needs.investigate.outputs.review }}");
    assert.doesNotMatch(JSON.stringify(review), /OPENAI_API_KEY/);
  }
});

test("review and triage use one repository read scope while board access stays separate", () => {
  const load = name => YAML.parse(fs.readFileSync(path.join(__dirname, "../../workflows/" + name + ".yml"), "utf8"));
  const issue = load("triage-issues").jobs;
  const reference = workflow.jobs["code-review"].permissions;
  assert.deepEqual(issue.intake.permissions, reference);
  assert.deepEqual(load("triage-security").jobs.aggregate.permissions, reference);
  assert.deepEqual(issue.board.permissions, { contents: "read" });
  assert.ok(Object.values(reference).every(level => level === "read"));
});
