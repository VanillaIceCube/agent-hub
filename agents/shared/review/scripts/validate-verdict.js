"use strict";

const schema = require("../config/review.schema.json");

function isPassingVerdict(verdict) {
  return verdict === "APPROVE" || verdict === "COMMENT";
}

function parseReview(raw) {
  if (!raw || Buffer.byteLength(raw) > 48000) throw new Error("Missing or oversized review.");
  const review = JSON.parse(raw);
  const text = value => typeof value === "string" && value.trim().length > 0;
  if (!schema.properties.verdict.enum.includes(review?.verdict) || !text(review.summary) ||
      (review.general_suggestion !== null && !text(review.general_suggestion)) ||
      !Array.isArray(review.findings) || !schema.required.every(key => Object.hasOwn(review, key)) || Object.keys(review).length !== schema.required.length) {
    throw new Error("Invalid review result.");
  }
  const checks = schema.properties.checks;
  if (!Array.isArray(review.checks) || review.checks.length !== checks.minItems ||
      review.checks.some(row => !text(row?.detail) || !checks.items.properties.status.enum.includes(row.status) ||
        Object.keys(row).length !== checks.items.required.length)) {
    throw new Error("Invalid review scorecard.");
  }
  const fields = schema.properties.findings.items;
  for (const finding of review.findings) {
    if (!text(finding?.path) || !Number.isSafeInteger(finding.line) || finding.line < 1 ||
        !fields.properties.check.enum.includes(finding.check) || typeof finding.blocking !== "boolean" ||
        ![finding.title, finding.quote, finding.impact, finding.fix].every(text) ||
        Object.keys(finding).length !== fields.required.length) {
      throw new Error("Invalid review finding.");
    }
  }
  const hasBlocker = review.findings.some(finding => finding.blocking);
  const hasFeedback = review.findings.length > 0 || review.general_suggestion !== null;
  if ((review.verdict === "APPROVE" && hasFeedback) ||
      (review.verdict === "COMMENT" && (!hasFeedback || hasBlocker)) ||
      (review.verdict === "REQUEST_CHANGES" && !hasBlocker)) {
    throw new Error("Review findings contradict the verdict.");
  }
  if (review.verdict === "REQUEST_CHANGES") {
    if (review.checks.every(row => row.status === "passed")) {
      throw new Error("Review scorecard cannot pass every check when requesting changes.");
    }
    for (const finding of review.findings) {
      if (finding.blocking && finding.check !== null && review.checks[finding.check - 1].status !== "failed") {
        throw new Error("Blocking finding must reference a failed scorecard check.");
      }
    }
  }
  if (isPassingVerdict(review.verdict)) {
    const allowed = ["passed", "not_applicable"];
    if (review.verdict === "COMMENT") allowed.push("suggestion");
    if (review.checks.some(row => !allowed.includes(row.status))) {
      throw new Error("Review scorecard contradicts the verdict.");
    }
  }
  if (review.major_upgrade_brief !== null) {
    const brief = review.major_upgrade_brief;
    const keys = schema.properties.major_upgrade_brief.anyOf[0].required;
    if (!brief || Object.keys(brief).length !== keys.length ||
        !keys.every(key => key === "sources" ? Array.isArray(brief.sources) && brief.sources.every(text) : text(brief[key]))) {
      throw new Error("Invalid major upgrade brief.");
    }
  }
  return review;
}

function validateVerdict(raw, { eligible, major, assess }) {
  const review = parseReview(raw);
  if ((major || review.major_upgrade_brief) && !assess) throw new Error("Unexpected upgrade brief.");
  const brief = assess?.(review, { requireMajorUpgradeBrief: major }) || {};
  if (review.verdict === "INCOMPLETE") {
    return { review, failure: "Essential review evidence was unavailable." };
  }
  if (brief.unavailable) return { review, failure: brief.unavailable };
  if (isPassingVerdict(review.verdict) && !eligible) {
    return { review, failure: "The upstream checks do not permit a passing review." };
  }
  return { review, details: brief.details };
}

module.exports = { isPassingVerdict, parseReview, validateVerdict };
