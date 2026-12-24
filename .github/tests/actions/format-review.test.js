"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { reviewerFor } = require("../../scripts/review-context");
const { formatReview } = require("../../actions/publish-ai-review/format-review");
const { approval, changeRequest, finding, forReviewer } = require("../../../agents/shared/tests/fixtures/review");

test("each reviewer identifies its own checks, blockers and fixes", () => {
  for (const [role, checks, blocker, fix] of [
    ["obi-wan", ["Functionality", "Reliability", "Performance", "Architecture", "Parity", "Maintainability"], "⚡", "🧭"],
    ["lint-eastwood", ["Lint", "Tests", "Build"], "🧨", "🧰"],
    ["clerk-kent", ["Issue Management", "Pull Request", "Documentation", "Changelog"], "🗞️", "🖋️"],
    ["robo-cop", ["CodeQL", "Secret Scan", "Vulnerability", "Malware", "Trust Boundaries", "Access Control", "Data Protection"], "🚨", "🛡️"],
  ]) {
    const reviewer = reviewerFor(role);
    const { summary, comments } = formatReview(reviewer, forReviewer(reviewer, changeRequest));
    assert.ok(summary.includes(reviewer.name + " · " + reviewer.scorecard.role + " · " + blocker + " Changes Requested"));
    assert.ok(summary.includes("| 📊 Result |"));
    assert.deepEqual([...summary.matchAll(/^\| \*\*(.+?)\*\* \|/gm)].map(match => match[1]), checks);
    assert.doesNotMatch(summary, /Overall CI|General Suggestion/i);
    assert.ok(comments[0].body.startsWith(`### ${blocker} ${finding.title} · Blocking [1]`));
    assert.ok(comments[0].body.includes("> " + finding.quote));
    assert.ok(comments[0].body.includes(`| ⚠️ Impact | ${fix} Fix |`));
    const optional = formatReview(reviewer, {
      ...forReviewer(reviewer), verdict: "COMMENT", findings: [{ ...finding, blocking: false }],
    });
    assert.ok(optional.comments[0].body.includes(`| 💡 Why | ${fix} Try |`));
  }
});

test("the scorecard distinguishes an inapplicable check from one the reviewer did not reach", () => {
  const checks = [changeRequest.checks[0], { status: "not_applicable", detail: "No UI changes." },
    { status: "not_reviewed", detail: "Stopped at a verified blocker." }];
  const { summary } = formatReview(reviewerFor("obi-wan"), forReviewer(reviewerFor("obi-wan"), { ...changeRequest, checks }));
  assert.ok(summary.includes("➖ Not applicable"));
  assert.ok(summary.includes("⬜ Not reviewed"));
});

test("references follow the inline order including multiple findings on one check", () => {
  const review = { ...changeRequest, findings: [
    finding, { ...finding, line: 43 }, { ...finding, check: null, line: 44, blocking: false },
  ] };
  const { summary, comments } = formatReview(reviewerFor("obi-wan"), forReviewer(reviewerFor("obi-wan"), review));
  assert.match(summary, /Functionality.*\[1\] \[2\]/);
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
  const { summary, comments } = formatReview(reviewerFor("robo-cop"), forReviewer(reviewerFor("robo-cop"), review));
  for (const text of [summary, comments[0].body]) {
    assert.doesNotMatch(text, /### fake|@team|<!--|\[link\]/);
    assert.ok(text.includes("a&#124;b"));
    for (const row of text.split("\n").filter(line => line.startsWith("|"))) assert.equal(row.split("|").length, 4);
  }
});

test("a verified record update leaves an unmet criterion visible alongside off-diff documentation findings", () => {
  const clerk = reviewerFor("clerk-kent");
  const review = forReviewer(clerk, changeRequest);
  review.checks[2] = { status: "suggestion", detail: "Setup omits a prerequisite." };
  review.findings = [
    { ...finding, path: null, line: null, title: "Criterion 2 still fails" },
    { ...finding, path: null, line: null, check: 3, blocking: false, title: "List Node in Setup" },
  ];
  const { summary, comments } = formatReview(clerk, review, undefined, ["Verified progress."]);
  assert.match(summary, /Issue Management.*📝 Updated.*Failed.*\[1\]/);
  assert.match(summary, /Documentation.*Suggestion.*\[2\]/);
  assert.match(summary, /Criterion 2 still fails · Blocking \[1\]/);
  assert.match(summary, /List Node in Setup · Optional \[2\]/);
  assert.deepEqual(comments, []);
  assert.doesNotMatch(formatReview(clerk, review).summary, /📝 Updated/);
});

test("an optional Reliability finding leaves the Parity row unmarked", () => {
  const reviewer = reviewerFor("obi-wan");
  const review = forReviewer(reviewer);
  review.verdict = "COMMENT";
  review.checks[1] = { status: "suggestion", detail: "Missing regression test for retries." };
  review.checks[4] = { status: "passed", detail: "This app intentionally has a different default." };
  review.findings = [{ ...finding, blocking: false, check: 2, title: "Exercise the retry path" }];
  const { summary } = formatReview(reviewer, review);
  assert.match(summary, /Reliability.*Missing regression test.*\[1\]/);
  assert.match(summary, /Parity.*Passed.*intentionally/);
  assert.doesNotMatch(summary, /Parity.*\[1\]/);
});
