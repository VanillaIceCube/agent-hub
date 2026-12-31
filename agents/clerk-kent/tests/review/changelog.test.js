"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const reviewer = require("../../review/scripts/reviewer");
const { parseReview } = require("../../../shared/review/scripts/validate-verdict");
const { forReviewer, finding } = require("../../../shared/tests/fixtures/review");

function change(filename, before, after) {
  return { filename, status: "modified", additions: 1, deletions: 1, patch: "@@ -1 +1 @@\n-" + before + "\n+" + after };
}

const manifest = change("frontend/package.json", '    "vite": "^8.4.5",', '    "vite": "^8.4.6",');
const lock = change("frontend/package-lock.json", '      "version": "8.4.5",', '      "version": "8.4.6",');

function proposed(kind = "missing", evidence = "The tool runs in a documented workflow.") {
  const review = forReviewer(reviewer);
  review.verdict = "REQUEST_CHANGES";
  review.checks[3] = { status: "failed", detail: "Add a changelog entry." };
  review.findings = [{ ...finding, check: 4, path: null, line: null, changelog: { kind, evidence } }];
  return review;
}

async function assess(files, review = proposed(), pr = {}) {
  await reviewer.applyPolicy(review, {
    pr: { dependabot: true, changedFiles: files.length, ...pr }, pullFiles: async () => files,
  });
  return parseReview(JSON.stringify(review), reviewer);
}

test("only a complete verified dependency scope exempts a routine update", async () => {
  const image = "FROM node:26@sha256:";
  const docker = change("frontend/docker/Dockerfile", image + "a".repeat(64) + " AS build", image + "b".repeat(64) + " AS build");
  for (const files of [[manifest, lock], [lock], [docker, { ...docker, filename: docker.filename + ".hotswap" }],
    [change("backend/pyproject.toml", '    "django==6.1.3",', '    "django==6.1.4",')],
    [change("compose.yml", "  image: nginx:1.1", "  image: nginx:1.2")]]) {
    const review = await assess(files);
    assert.equal(review.verdict, "APPROVE");
    assert.deepEqual(review.findings, []);
    assert.equal(review.checks[3].status, "not_applicable");
  }

  for (const files of [[], [manifest, manifest], [manifest, change("app.js", "before", "after")],
    [change("package.json", '  "build": "vite"', '  "build": "vite build"')],
    [change("Dockerfile", "RUN install", "RUN uninstall")], [{ ...docker, additions: 2 }],
    [change("Dockerfile", "FROM node:26", "FROM node")], [{ ...manifest, previous_filename: "app.js" }],
    [{ ...manifest, status: "renamed" }], [{ ...lock, patch: undefined }]]) {
    assert.equal((await assess(files)).verdict, "COMMENT");
  }
  for (const pr of [{ dependabot: false }, { changedFiles: 2 }]) {
    assert.equal((await assess([manifest], proposed(), pr)).verdict, "COMMENT");
  }
});

test("a missing entry needs evidence of reader impact and cannot block, even on a migration", async () => {
  assert.equal((await assess([], proposed("missing", null))).verdict, "APPROVE");
  const migration = proposed("dependency_impact", "The new compiler requires Node 24. CI still uses Node 22.");
  const review = await assess([manifest, lock], migration);
  assert.equal(review.verdict, "COMMENT");
  assert.equal(review.findings[0].blocking, false);
  assert.equal(review.checks[3].status, "suggestion");
});

test("exemption preserves optional advice and other scorecard rows", async () => {
  const review = proposed();
  const advice = "Consider adding an example of the new setup command.";
  review.general_suggestion = advice;
  review.checks[2] = { status: "suggestion", detail: advice };
  const result = await assess([manifest], review);
  assert.equal(result.verdict, "COMMENT");
  assert.equal(result.general_suggestion, advice);
  assert.deepEqual(result.findings, []);
  assert.equal(result.checks[2].detail, advice);
});

test("unverified harm is advisory and incomplete evidence cannot be converted to approval", async () => {
  const uncertain = proposed("dangerous", null);
  assert.equal((await assess([], uncertain)).verdict, "COMMENT");
  const incomplete = proposed();
  incomplete.verdict = "INCOMPLETE";
  incomplete.checks[0] = { status: "unavailable", detail: "Cannot read linked issue." };
  assert.equal((await assess([manifest], incomplete)).verdict, "INCOMPLETE");
});

test("only the changelog row can carry a changelog assessment", () => {
  const review = proposed();
  for (const patch of [{ changelog: null }, { check: 3 }, { changelog: { kind: "invalid", evidence: null } },
    { changelog: { kind: "missing", evidence: 42 } }, { changelog: { kind: "missing", evidence: null, extra: 1 } },
    { check: 3, path: "CHANGELOG.md", line: 1, changelog: null }]) {
    const invalid = { ...review, findings: [{ ...review.findings[0], ...patch }] };
    assert.throws(() => parseReview(JSON.stringify(invalid), reviewer), /changelog/);
  }
});
