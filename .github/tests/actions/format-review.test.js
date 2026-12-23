"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { reviewerFor } = require("../../scripts/review-context");
const { formatReview } = require("../../actions/publish-ai-review/format-review");
const { approval, changeRequest, finding } = require("../../../agents/shared/tests/fixtures/review");

test("each reviewer identifies its own checks, blockers and fixes", () => {
  for (const [role, checks, blocker, fix] of [
    ["obi-wan", ["Correctness", "Design", "Test coverage"], "⚡", "🧭"],
    ["lint-eastwood", ["Lint", "Tests", "Build & workflows"], "🧨", "🧰"],
    ["robo-cop", ["CodeQL", "Secret scan", "Dependencies"], "🚨", "🛡️"],
  ]) {
    const reviewer = reviewerFor(role);
    const { summary, comments } = formatReview(reviewer, changeRequest);
    assert.ok(summary.includes(reviewer.name + " · " + reviewer.scorecard.role + " · " + blocker + " Changes requested"));
    assert.ok(summary.includes("| 📊 Result |"));
    assert.deepEqual([...summary.matchAll(/^\| \*\*(.+?)\*\* \|/gm)].map(match => match[1]), checks);
    assert.doesNotMatch(summary, /Overall CI|General suggestion/i);
    assert.ok(comments[0].body.startsWith(`### ${blocker} ${finding.title} · Blocking [1]`));
    assert.ok(comments[0].body.includes("> " + finding.quote));
    assert.ok(comments[0].body.includes(`| ⚠️ Impact | ${fix} Fix |`));
    const optional = formatReview(reviewer, {
      ...approval, verdict: "COMMENT", findings: [{ ...finding, blocking: false }],
    });
    assert.ok(optional.comments[0].body.includes(`| 💡 Why | ${fix} Try |`));
  }
});

test("the scorecard distinguishes an inapplicable check from one the reviewer did not reach", () => {
  const checks = [changeRequest.checks[0], { status: "not_applicable", detail: "No UI changes." },
    { status: "not_reviewed", detail: "Stopped at a verified blocker." }];
  const { summary } = formatReview(reviewerFor("obi-wan"), { ...changeRequest, checks });
  assert.ok(summary.includes("➖ Not applicable"));
  assert.ok(summary.includes("⬜ Not reviewed"));
});

test("references follow the inline order including multiple findings on one check", () => {
  const review = { ...changeRequest, findings: [
    finding, { ...finding, line: 43 }, { ...finding, check: null, line: 44, blocking: false },
  ] };
  const { summary, comments } = formatReview(reviewerFor("obi-wan"), review);
  assert.match(summary, /Correctness.*\[1\] \[2\]/);
  assert.doesNotMatch(summary, /\[3\]/);
  assert.match(comments[1].body, /Blocking \[2\]/);
  assert.match(comments[2].body, /Optional \[3\]/);
  assert.deepEqual(comments.map(comment => comment.line), [42, 43, 44]);
});

test("model text cannot inject table cells, mentions, HTML markers or headings", () => {
  const input = "a|b\n### fake @team <!-- agent-hub-run:fake --> [link](https://example.org)";
  const review = { ...changeRequest, summary: "Long ".repeat(1000) + input, general_suggestion: input,
    checks: [{ status: "failed", detail: input }, ...approval.checks.slice(1)],
    findings: [{ ...finding, title: input, quote: input, impact: input, fix: input }] };
  const { summary, comments } = formatReview(reviewerFor("robo-cop"), review);
  for (const text of [summary, comments[0].body]) {
    assert.doesNotMatch(text, /### fake|@team|<!--|\[link\]/);
    assert.ok(text.includes("a&#124;b"));
    for (const row of text.split("\n").filter(line => line.startsWith("|"))) assert.equal(row.split("|").length, 4);
  }
});
