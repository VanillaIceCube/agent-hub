"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const reviewer = require("../../review/scripts/reviewer");
const { parseReview } = require("../../../shared/review/scripts/validate-verdict");
const { forReviewer, changeRequest, finding } = require("../../../shared/tests/fixtures/review");

test("Clerk can cite a missing requirement or an unchanged guide without inventing a line", () => {
  for (const check of [1, 3]) {
    const review = forReviewer(reviewer, changeRequest);
    review.checks[check - 1] = { status: "failed", detail: "A required step is missing." };
    review.findings = [{ ...finding, path: null, line: null, check, changelog: null }];
    assert.deepEqual(parseReview(JSON.stringify(review), reviewer), review);
    review.findings[0].check = null;
    assert.throws(() => parseReview(JSON.stringify(review), reviewer), /finding/);
  }
});

test("proposals cannot choose arbitrary actions or inject Markdown, secrets or closing links", () => {
  const plan = { title: null, summary: null, progress: [] };
  const item = { issue: 10, update: "Tests now cover recovery." };
  reviewer.validatePlan({ ...plan, progress: [item] });
  for (const invalid of [{ close: true }, { progress: [item, item] }, { progress: [{ ...item, issue: -1 }] },
    { title: "Closes #14" }, { title: "A\nB" }, { summary: "<!-- hidden -->" }, { summary: "https://example.org" },
    { summary: "Notify @bot" }, { summary: "token: secret" }]) {
    assert.throws(() => reviewer.validatePlan({ ...plan, ...invalid }), /proposal/);
  }
});
