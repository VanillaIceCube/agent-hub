"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const reviewer = require("../../../lint-eastwood/review/scripts/reviewer");
const { validateVerdict } = require("../../review/scripts/validate-verdict");

const { finding, changeRequest: result, approval } = require("../fixtures/review");

test("rejects malformed, oversized and contradictory verdicts", () => {
  for (const raw of ["", "{", "a".repeat(48001), "null", ...[
    { verdict: "APPROVE" }, { verdict: "COMMENT" }, { verdict: "ACCEPT" }, { findings: [] }, { summary: " " },
    { findings: [{ ...finding, line: 0 }] }, { findings: [{ ...finding, fix: "" }] },
    { findings: [{ ...finding, blocking: false }] }, { findings: [{ ...finding, check: 4 }] },
    { checks: [] }, { checks: [...approval.checks, approval.checks[0]] }, { general_suggestion: " " },
    { ...approval, verdict: "COMMENT" }, { ...approval, general_suggestion: "Fix this" },
    { ...approval, checks: result.checks }, { ...approval, verdict: "COMMENT", findings: [finding] },
    { extra: true }, { major_upgrade_brief: {} },
  ].map(change => JSON.stringify({ ...result, ...change }))]) {
    assert.throws(() => validateVerdict(raw, { reviewer, eligible: true }), /review|verdict|JSON|brief/i);
  }
});

test("a blocker must point to a failed check even when another check failed", () => {
  const second = { ...finding, check: 2, line: 43 };
  const review = { ...result, findings: [finding, second] };
  assert.throws(() => validateVerdict(JSON.stringify(review), { reviewer, eligible: true }), /scorecard/);

  const optional = { ...second, blocking: false };
  const mixed = { ...result, findings: [finding, optional] };
  assert.deepEqual(validateVerdict(JSON.stringify(mixed), { reviewer, eligible: true }).review, mixed);
});

test("a change request cannot report all checks passed, even for an unassigned blocker", () => {
  for (const check of [1, null]) {
    const review = { ...result, checks: approval.checks, findings: [{ ...finding, check }] };
    assert.throws(() => validateVerdict(JSON.stringify(review), { reviewer, eligible: true }), /scorecard/);
  }
});

test("only eligible reviews can pass with an approval or a summary comment", () => {
  for (const verdict of ["APPROVE", "COMMENT"]) {
    const review = { ...approval, verdict, general_suggestion: verdict === "COMMENT" ? "Add a usage example." : null };
    const raw = JSON.stringify(review);
    const checked = validateVerdict(raw, { reviewer, eligible: true });
    assert.deepEqual(checked.review, review);
    assert.equal(checked.failure, undefined);
    assert.match(validateVerdict(raw, { reviewer, eligible: false }).failure, /upstream/);
  }
});

test("passing reviews distinguish missing evidence from an out-of-scope check", () => {
  for (const verdict of ["APPROVE", "COMMENT"]) {
    const review = { ...approval, verdict, general_suggestion: verdict === "COMMENT" ? "Add a usage example." : null };
    const check = status => validateVerdict(JSON.stringify({
      ...review, checks: [...approval.checks.slice(0, 2), { status, detail: "Build check." }],
    }), { reviewer, eligible: true });
    for (const status of ["failed", "skipped", "unavailable", "not_reviewed"]) {
      assert.throws(() => check(status), /scorecard/, verdict + " with " + status);
    }
    assert.equal(check("not_applicable").failure, undefined);
    if (verdict === "COMMENT") assert.equal(check("suggestion").failure, undefined);
    else assert.throws(() => check("suggestion"), /scorecard/);
  }
});

test("keeps blocked verdicts available for the summary without allowing publication", () => {
  const incomplete = JSON.stringify({ ...approval, verdict: "INCOMPLETE" });
  assert.match(validateVerdict(incomplete, { reviewer, eligible: true }).failure, /evidence/);
  assert.deepEqual(validateVerdict(JSON.stringify(result), { reviewer, eligible: false }).review, result);
});

test("only a reviewer with an upgrade policy can assess a major upgrade", () => {
  const raw = JSON.stringify(approval);
  const settings = { reviewer, major: true, eligible: true };
  assert.throws(() => validateVerdict(raw, settings), /Unexpected upgrade brief/);
  const assess = (review, { requireMajorUpgradeBrief }) => {
    assert.deepEqual(review, approval);
    assert.equal(requireMajorUpgradeBrief, true);
    return { unavailable: "Missing upgrade evidence" };
  };
  assert.equal(validateVerdict(raw, { ...settings, reviewer: { ...reviewer, assess } }).failure, "Missing upgrade evidence");
});

test("the last configured row can own a finding, but out-of-range and truncated scorecards cannot pass", () => {
  const { forReviewer } = require("../fixtures/review");
  for (const reviewer of [require("../../../obi-wan/review/scripts/reviewer"), require("../../../robo-cop/review/scripts/reviewer")]) {
    const review = forReviewer(reviewer, result);
    const count = review.checks.length;
    review.checks[count - 1] = review.checks[0];
    review.findings = [{ ...finding, check: count }];
    const validate = () => validateVerdict(JSON.stringify(review), { reviewer, eligible: true });
    assert.equal(validate().review.findings[0].check, count);
    review.findings[0].check++;
    assert.throws(validate, /finding/);
    review.checks.pop();
    assert.throws(validate, /scorecard/);
  }
});

test("body findings require explicit permission independently of the bookkeeping schema", () => {
  const raw = JSON.stringify({ ...result, findings: [{ ...finding, path: null, line: null }] });
  assert.throws(() => validateVerdict(raw, { reviewer, eligible: true }), /finding/);
  const allowed = { ...reviewer, allowBodyFindings: true };
  assert.equal(validateVerdict(raw, { reviewer: allowed, eligible: true }).review.findings[0].path, null);
});
