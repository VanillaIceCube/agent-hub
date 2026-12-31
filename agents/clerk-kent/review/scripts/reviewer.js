"use strict";

const { readRecords, updateRecords } = require("./bookkeeping");
const { changelogSchema, validateFinding, mayPass, applyPolicy } = require("./changelog");
const { filtered } = require("../../../shared/core/scripts/repository-evidence");

const bookkeepingSchema = {
  type: "object",
  additionalProperties: false,
  required: ["title", "summary", "progress"],
  properties: {
    title: { type: ["string", "null"] },
    summary: { type: ["string", "null"] },
    progress: {
      type: "array",
      items: {
        type: "object", additionalProperties: false, required: ["issue", "update"],
        properties: { issue: { type: "integer" }, update: { type: "string" } },
      },
    },
  },
};

// These fields can reach GitHub outside the escaped scorecard. Never accept links,
// mentions, closing references, hidden markup or extra instructions in them.
function isPlainText(value, limit) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= limit &&
    !/[\p{C}<>@#\[\]`]|https?:\/\/|www\./iu.test(value) && filtered(value) === value;
}

function validatePlan(plan) {
  if (!plan || Object.keys(plan).length !== 3 || !Array.isArray(plan.progress) || plan.progress.length > 10 ||
      (plan.title !== null && !isPlainText(plan.title, 150)) || (plan.summary !== null && !isPlainText(plan.summary, 800))) {
    throw new Error("Invalid bookkeeping proposal.");
  }
  const seen = new Set();
  for (const item of plan.progress) {
    if (!Number.isSafeInteger(item?.issue) || item.issue < 1 || seen.has(item.issue) ||
        Object.keys(item).length !== 2 || !isPlainText(item.update, 800)) {
      throw new Error("Invalid issue progress proposal.");
    }
    seen.add(item.issue);
  }
}

module.exports = {
  name: "Clerk Kent", allowBodyFindings: true, bookkeepingSchema, validatePlan, readRecords, updateRecords,
  changelogSchema, validateFinding, mayPass, applyPolicy,
  scorecard: {
    icon: "📰", role: "Bookkeeper", heading: "🗞️ Review Area",
    checks: ["Issue Management", "Pull Request", "Documentation", "Changelog"],
    blocker: "🗞️", suggestion: "✏️", fix: "🖋️",
  },
};
