"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const YAML = require("yaml");
const { reviewerFor, taskFor, reviewChecks } = require("../../scripts/reviewers");

const root = path.resolve(__dirname, "../../../agents");

test("each PR reviewer has a unique publishing identity and alert triage has none", () => {
  for (const file of fs.globSync("*/review/scripts/reviewer.js", { cwd: root })) {
    const reviewer = require(path.join(root, file));
    assert.equal(reviewerFor(reviewer.name), reviewer);
  }
  assert.throws(() => taskFor("triage"), /PR reviewer/);
  assert.throws(() => reviewerFor(undefined), /Unknown reviewer/);
});

test("thread checks use the actual GitHub job names for each reviewer", () => {
  const expected = {};
  for (const file of ["review-code.yml", "review-build.yml", "review-security.yml"]) {
    const workflow = YAML.parse(fs.readFileSync(path.join(__dirname, "../../workflows", file), "utf8"));
    const job = workflow.jobs.review;
    const publisher = job.steps.find(step => step.uses === "./.github/actions/publish-ai-review");
    expected[publisher.with.persona_name] = [job.name, `${workflow.name} / ${job.name}`];
  }
  assert.deepEqual(reviewChecks, expected);
});

test("agent scripts depend only on their own code and shared agent code", () => {
  for (const file of fs.globSync("**/scripts/**/*.js", { cwd: root })) {
    const owner = file.split(path.sep)[0];
    const script = path.join(root, file);
    require(script);
    for (const dependency of require.cache[script].children) {
      const target = path.relative(root, dependency.filename);
      const [directory] = target.split(path.sep);
      assert.ok(directory === owner || directory === "shared", `${file} imports ${target}`);
    }
  }
});

test("each agent script has a matching test under its responsibility", () => {
  const scripts = fs.globSync("*/*/scripts/*.js", { cwd: root });
  const expected = scripts.map(file => {
    const [agent, task, , name] = file.split(path.sep);
    assert.match(agent, /^[a-z]+(?:-[a-z]+)*$/);
    assert.match(name, /^[a-z0-9]+(?:-[a-z0-9]+)*\.js$/);
    return path.join(agent, "tests", task, name.replace(/\.js$/, ".test.js"));
  });
  const actual = fs.globSync("*/tests/**/*.test.js", { cwd: root });
  assert.deepEqual(actual.sort(), expected.sort());
});

test("role registry, personas and workflow rounds agree with the shared policy", () => {
  const { reviewers, limits } = require("../../../agents/shared/core/scripts/policy");
  const { jobs } = YAML.parse(fs.readFileSync(path.resolve(__dirname, "../../workflows/review-handoff.yml"), "utf8"));
  assert.equal(Object.keys(jobs).filter(name => name.startsWith("consult")).length, limits.rounds);
  assert.equal(Object.keys(reviewChecks).length, reviewers.length);
  for (const role of reviewers) {
    const { directory, reviewer } = taskFor(role);
    assert.ok(fs.readFileSync(path.join(root, directory, "../prompts/persona.md"), "utf8").includes(reviewer.name));
    assert.equal(typeof reviewer.required, "function");
    assert.equal(typeof reviewer.prerequisites, "function");
    assert.ok(jobs.questions.if.includes("inputs.role == '" + role + "'"));
  }
});

test("gateway identity checks and task instructions do not load the PR preparation job", () => {
  for (const name of ["review-gateway", "review-session", "triage-task"]) {
    const source = fs.readFileSync(path.resolve(__dirname, "../../scripts", name + ".js"), "utf8");
    assert.doesNotMatch(source, /require\(["']\.\/prepare-review["']\)/);
  }
  const tasks = fs.readFileSync(path.resolve(__dirname, "../../scripts/triage-task.js"), "utf8");
  assert.doesNotMatch(tasks, /You are |Return a JSON|Follow the|\.md["']/);
});
