"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { temporaryDirectory } = require("../../../agents/shared/tests/fixtures/temporary-directory");
const { spawnSync } = require("node:child_process");
const YAML = require("yaml");

test("each reviewer gets the same diff and discussion paths with Git access in subject for code review", () => {
  const load = file => YAML.parse(fs.readFileSync(path.join(__dirname, "../..", file), "utf8"));
  const action = load("actions/write-review-context/action.yml");
  const [write] = action.runs.steps;
  assert.equal(write.run, 'node "$GITHUB_ACTION_PATH/write-review-context.js"');
  assert.equal(write["working-directory"], "${{ inputs.working_directory }}");
  assert.deepEqual(write.env, {
    CONTEXT_PATH: "${{ inputs.context_path }}",
    PRIOR_REVIEWS_PATH: "${{ inputs.prior_reviews_path }}",
    DIFF_PATH: "${{ inputs.diff_path }}",
  });
  for (const kind of ["code", "build", "security"]) {
    const { steps } = load(`workflows/review-${kind}.yml`).jobs.review;
    const context = steps.find(step => step.uses === "./.github/actions/write-review-context");
    const history = steps.find(step => step.uses === "./.github/actions/get-prior-ai-reviews");
    assert.equal(context.if, "steps.pr-diff.outputs.truncated != 'true'");
    assert.equal(context.with.working_directory ?? action.inputs.working_directory.default, kind === "code" ? "subject" : ".");
    assert.equal(context.with.prior_reviews_path, history.with.output_path);
    assert.equal(context.with.diff_path, "${{ steps.pr-diff.outputs.linediff_path }}");
    assert.equal(context.with.context_path, "${{ runner.temp }}/" + kind + "-review-context.txt");
  }
});

test("the context command rejects unrecognized tasks and refuses to create a partial build review", t => {
  const cwd = temporaryDirectory(t);
  const run = name => spawnSync(process.execPath, [require.resolve("../../actions/write-review-context/write-review-context")], {
    cwd, encoding: "utf8",
    env: {
      ...process.env, CONTEXT_PATH: name, LINT_RESULT: "success", TEST_RESULT: "failure",
      LINT_EVIDENCE: "{}", TEST_EVIDENCE: '{"test_release_status":"failure"}',
    },
  });
  for (const name of ["security-alerts.json", "unregistered.txt"]) {
    assert.equal(run(name).status, 1);
    assert.ok(!fs.existsSync(path.join(cwd, name)));
  }
  const build = run("build-review-context.txt");
  assert.equal(build.status, 1);
  assert.match(build.stderr, /Missing diagnostic log for test_release/);
});
