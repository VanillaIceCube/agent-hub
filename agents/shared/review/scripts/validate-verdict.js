"use strict";

const template = require("../config/review.schema.json");

function gateCheck(result, failure) {
  if (result === "success") return { status: "passed", detail: "The gate passed." };
  return { status: result === "failure" ? "failed" : "unavailable", detail: failure };
}

function isPassingVerdict(verdict) {
  return verdict === "APPROVE" || verdict === "COMMENT";
}

function reviewSchema({ scorecard, allowBodyFindings, bookkeepingSchema, changelogSchema }) {
  const schema = structuredClone(template);
  const { checks, findings } = schema.properties;
  checks.minItems = checks.maxItems = scorecard.checks.length;
  const fields = findings.items.properties;
  fields.check.enum = [...scorecard.checks.map((_, index) => index + 1), null];
  if (allowBodyFindings) {
    fields.path.type = ["string", "null"];
    fields.line.type = ["integer", "null"];
  }
  if (bookkeepingSchema) {
    schema.properties.bookkeeping = bookkeepingSchema;
    schema.required.push("bookkeeping");
  }
  if (changelogSchema) {
    fields.changelog = changelogSchema;
    findings.items.required.push("changelog");
  }
  return schema;
}

function parseReview(raw, reviewer) {
  const schema = reviewSchema(reviewer);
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
    const bodyFinding = reviewer.allowBodyFindings && finding?.path === null && finding.line === null && finding.check !== null;
    if ((!bodyFinding && (!text(finding?.path) || !Number.isSafeInteger(finding.line) || finding.line < 1)) ||
        !fields.properties.check.enum.includes(finding.check) || typeof finding.blocking !== "boolean" ||
        ![finding.title, finding.quote, finding.impact, finding.fix].every(text) ||
        !fields.required.every(key => Object.hasOwn(finding, key)) || Object.keys(finding).length !== fields.required.length) {
      throw new Error("Invalid review finding.");
    }
    reviewer.validateFinding?.(finding);
  }
  if (reviewer.bookkeepingSchema) reviewer.validatePlan(review.bookkeeping);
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

function validateVerdict(raw, { eligible, major, reviewer }) {
  const review = parseReview(raw, reviewer);
  const { assess } = reviewer;
  if ((major || review.major_upgrade_brief) && !assess) throw new Error("Unexpected upgrade brief.");
  const brief = assess?.(review, { requireMajorUpgradeBrief: major }) || {};
  if (review.verdict === "INCOMPLETE") {
    // Keep model text in the review summary. Only trusted scorecard labels enter CI annotations.
    const missing = reviewer.scorecard.checks.filter((_, i) => review.checks[i].status === "unavailable");
    const scope = missing.length ? " for " + missing.join(", ") : "";
    return { review, failure: `Review evidence was unavailable${scope}. See the review summary for details.` };
  }
  if (brief.unavailable) return { review, failure: brief.unavailable };
  if (isPassingVerdict(review.verdict) && !eligible) {
    return { review, failure: "The upstream checks do not permit a passing review." };
  }
  return { review, details: brief.details };
}

module.exports = { gateCheck, reviewSchema, isPassingVerdict, parseReview, validateVerdict };
