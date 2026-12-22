"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { validateVerdict } = require("../../review/scripts/validate-verdict");

const finding = { path: "src/app.js", line: 42, body: "An empty list throws." };
const result = { verdict: "REQUEST_CHANGES", summary: "Check empty lists.", findings: [finding], major_upgrade_brief: null };
const approval = { ...result, verdict: "APPROVE", findings: [] };

test("rejects malformed, oversized and contradictory verdicts", () => {
  for (const raw of ["", "{", "a".repeat(48001), "null", ...[
    { verdict: "APPROVE" }, { verdict: "COMMENT" }, { verdict: "ACCEPT" }, { findings: [] }, { summary: " " },
    { findings: [{ ...finding, line: 0 }] }, { findings: [{ ...finding, body: "" }] },
    { extra: true }, { major_upgrade_brief: {} },
  ].map(change => JSON.stringify({ ...result, ...change }))]) {
    assert.throws(() => validateVerdict(raw, { eligible: true }), /review|verdict|JSON|brief/i);
  }
});

test("only eligible reviews can pass with an approval or a summary comment", () => {
  for (const verdict of ["APPROVE", "COMMENT"]) {
    const review = { ...approval, verdict };
    const raw = JSON.stringify(review);
    const checked = validateVerdict(raw, { eligible: true });
    assert.deepEqual(checked.review, review);
    assert.equal(checked.failure, undefined);
    assert.match(validateVerdict(raw, { eligible: false }).failure, /upstream/);
  }
});

test("keeps blocked verdicts available for the summary without allowing publication", () => {
  const incomplete = JSON.stringify({ ...approval, verdict: "INCOMPLETE" });
  assert.match(validateVerdict(incomplete, { eligible: true }).failure, /evidence/);
  assert.deepEqual(validateVerdict(JSON.stringify(result), { eligible: false }).review, result);
});

test("only a reviewer with an upgrade policy can assess a major upgrade", () => {
  const raw = JSON.stringify(approval);
  const settings = { major: true, eligible: true };
  assert.throws(() => validateVerdict(raw, settings), /Unexpected upgrade brief/);
  const assess = (review, { requireMajorUpgradeBrief }) => {
    assert.deepEqual(review, approval);
    assert.equal(requireMajorUpgradeBrief, true);
    return { unavailable: "Missing upgrade evidence" };
  };
  assert.equal(validateVerdict(raw, { ...settings, assess }).failure, "Missing upgrade evidence");
});
