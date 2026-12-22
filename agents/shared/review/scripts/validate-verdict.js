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
      !Array.isArray(review.findings) || !schema.required.every(key => Object.hasOwn(review, key)) || Object.keys(review).length !== schema.required.length) {
    throw new Error("Invalid review result.");
  }
  for (const finding of review.findings) {
    if (!text(finding?.path) || !Number.isSafeInteger(finding.line) || finding.line < 1 ||
        !text(finding.body) || Object.keys(finding).length !== schema.properties.findings.items.required.length) {
      throw new Error("Invalid review finding.");
    }
  }
  if ((isPassingVerdict(review.verdict) && review.findings.length) ||
      (review.verdict === "REQUEST_CHANGES" && !review.findings.length)) {
    throw new Error("Review findings contradict the verdict.");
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
