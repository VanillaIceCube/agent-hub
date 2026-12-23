"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { alertRefsFromBody } = require("../../triage/scripts/alert-tickets");
const { buildAlertRequest, groupsFromDraft, planReconciliation } = require("../../triage/scripts/alert-groups");
const { feed, group, issue } = require("../fixtures/alerts");

test("RoboCop respects model and effort overrides without changing the grouping limit", () => {
  const env = { GITHUB_REPOSITORY: "VanillaIceCube/notoli", ENABLE_WEB_SEARCH: "false" };
  for (const effort of ["none", "low", "medium", "high", "xhigh", "max"]) {
    const request = buildAlertRequest({ ...env, MODEL: "fixture-model", REASONING_EFFORT: effort }, "alerts");
    assert.equal(request.reasoning.effort, effort);
    assert.equal(request.model, "fixture-model");
    assert.equal(request.max_output_tokens, 16000);
  }
  for (const override of [{ MODEL: "bad model" }, { REASONING_EFFORT: "ultra" }, { ENABLE_WEB_SEARCH: "yes" }]) {
    assert.throws(() => buildAlertRequest({ ...env, ...override }, "alerts"));
  }
});

test("invalid grouping JSON stops reconciliation without printing the draft", () => {
  assert.throws(() => groupsFromDraft({ alerts: [{}] }, "private draft"), {
    message: "RoboCop returned invalid alert group JSON. No issues changed.",
  });
});

function assignmentNumbers(plan) {
  return Object.fromEntries(
    plan.assignments.map(({ group: plannedGroup, existingIssue }) => [
      plannedGroup.alert_refs.join("|"),
      existingIssue?.number ?? null,
    ]),
  );
}

function assertUniqueCoverage(plan, groups) {
  const refs = plan.assignments.flatMap(
    ({ group: plannedGroup }) => plannedGroup.alert_refs,
  );
  assert.deepEqual(
    [...refs].sort(),
    groups.flatMap((plannedGroup) => plannedGroup.alert_refs).sort(),
  );
  assert.equal(new Set(refs).size, refs.length);
}

test("unchanged alert coverage reuses the exact managed issue when prose changes", () => {
  const groups = [group(["dependabot:1", "dependabot:2"], "Fresh AI wording")];
  const plan = planReconciliation({
    repo: "fullstack-template",
    feed,
    groups,
    issues: [issue(10, ["dependabot:1", "dependabot:2"])],
  });

  assert.deepEqual(assignmentNumbers(plan), {
    "dependabot:1|dependabot:2": 10,
  });
  assert.deepEqual(plan.staleIssues, []);
  assertUniqueCoverage(plan, groups);
});

test("group and alert order changes do not change canonical issue matching", () => {
  const issues = [
    issue(10, ["dependabot:1", "dependabot:2"]),
    issue(11, ["dependabot:3"]),
  ];
  const first = planReconciliation({
    repo: "fullstack-template",
    feed,
    groups: [group(["dependabot:3"]), group(["dependabot:2", "dependabot:1"])],
    issues,
  });
  const second = planReconciliation({
    repo: "fullstack-template",
    feed,
    groups: [group(["dependabot:1", "dependabot:2"]), group(["dependabot:3"])],
    issues,
  });

  assert.deepEqual(assignmentNumbers(first), assignmentNumbers(second));
  assert.deepEqual(assignmentNumbers(first), {
    "dependabot:1|dependabot:2": 10,
    "dependabot:3": 11,
  });
  assertUniqueCoverage(
    first,
    first.assignments.map(({ group }) => group),
  );
});

test("splitting one group reuses one canonical issue without overlapping it", () => {
  const groups = [group(["dependabot:1"]), group(["dependabot:2"])];
  const plan = planReconciliation({
    repo: "fullstack-template",
    feed,
    groups,
    issues: [issue(10, ["dependabot:1", "dependabot:2"])],
  });

  assert.deepEqual(assignmentNumbers(plan), {
    "dependabot:1": 10,
    "dependabot:2": null,
  });
  assert.deepEqual(plan.staleIssues, []);
  assertUniqueCoverage(plan, groups);
});

test("merging groups keeps the oldest overlapping issue and supersedes the rest", () => {
  const groups = [group(["dependabot:1", "dependabot:2"])];
  const plan = planReconciliation({
    repo: "fullstack-template",
    feed,
    groups,
    issues: [issue(10, ["dependabot:1"]), issue(11, ["dependabot:2"])],
  });

  assert.deepEqual(assignmentNumbers(plan), {
    "dependabot:1|dependabot:2": 10,
  });
  assert.deepEqual(
    plan.staleIssues.map((staleIssue) => staleIssue.number),
    [11],
  );
  assertUniqueCoverage(plan, groups);
});

test("an added alert expands the overlapping canonical issue", () => {
  const groups = [group(["dependabot:1", "dependabot:2"])];
  const plan = planReconciliation({
    repo: "fullstack-template",
    feed,
    groups,
    issues: [issue(10, ["dependabot:1"])],
  });

  assert.deepEqual(assignmentNumbers(plan), {
    "dependabot:1|dependabot:2": 10,
  });
  assert.deepEqual(plan.staleIssues, []);
  assertUniqueCoverage(plan, groups);
});

test("resolved alerts are removed from reused coverage and empty issues close", () => {
  const groups = [group(["dependabot:1"])];
  const plan = planReconciliation({
    repo: "fullstack-template",
    feed,
    groups,
    issues: [
      issue(10, ["dependabot:1", "dependabot:2"]),
      issue(11, ["dependabot:3"]),
    ],
  });

  assert.deepEqual(assignmentNumbers(plan), { "dependabot:1": 10 });
  assert.deepEqual(
    plan.staleIssues.map((staleIssue) => staleIssue.number),
    [11],
  );
  assertUniqueCoverage(plan, groups);
});

test("a feed with no current alerts closes every open managed issue", () => {
  const plan = planReconciliation({
    repo: "fullstack-template",
    feed,
    groups: [],
    issues: [
      issue(10, ["dependabot:1"]),
      issue(11, ["dependabot:2"]),
      issue(12, ["code-scanning:1"], "codeql"),
    ],
  });

  assert.deepEqual(plan.assignments, []);
  assert.deepEqual(
    plan.staleIssues.map((staleIssue) => staleIssue.number),
    [10, 11],
  );
});

test("the known overlapping vulnerability tickets resolve to five canonical issues", () => {
  const canonical = [
    issue(593, ["dependabot:81", "dependabot:82"]),
    issue(621, ["dependabot:2", "dependabot:60"]),
    issue(622, ["dependabot:44", "dependabot:45"]),
    issue(623, [
      "dependabot:3",
      "dependabot:4",
      "dependabot:64",
      "dependabot:78",
      "dependabot:85",
      "dependabot:86",
    ]),
    issue(624, [
      "dependabot:65",
      "dependabot:66",
      "dependabot:67",
      "dependabot:68",
      "dependabot:69",
      "dependabot:74",
      "dependabot:80",
      "dependabot:84",
    ]),
  ];
  const overlapping = [
    issue(602, [
      "dependabot:44",
      "dependabot:45",
      "dependabot:81",
      "dependabot:82",
    ]),
    issue(604, [
      "dependabot:3",
      "dependabot:4",
      "dependabot:64",
      "dependabot:78",
    ]),
    issue(605, ["dependabot:69", "dependabot:84"]),
    issue(607, ["dependabot:84"]),
    issue(614, ["dependabot:80"]),
    issue(615, ["dependabot:74"]),
    issue(616, ["dependabot:69"]),
    issue(617, ["dependabot:68"]),
    issue(618, ["dependabot:67"]),
    issue(619, ["dependabot:66"]),
    issue(620, ["dependabot:65"]),
  ];
  const groups = canonical.map((canonicalIssue) =>
    group(alertRefsFromBody(canonicalIssue.body)),
  );
  const plan = planReconciliation({
    repo: "fullstack-template",
    feed,
    groups,
    issues: [...canonical, ...overlapping],
  });

  assert.deepEqual(
    Object.values(assignmentNumbers(plan)).sort((left, right) => left - right),
    [593, 621, 622, 623, 624],
  );
  assert.deepEqual(
    plan.staleIssues.map((staleIssue) => staleIssue.number),
    [602, 604, 605, 607, 614, 615, 616, 617, 618, 619, 620],
  );
  assertUniqueCoverage(plan, groups);
});
