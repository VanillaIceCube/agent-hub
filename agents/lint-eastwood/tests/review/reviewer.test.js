"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const reviewer = require("../../review/scripts/reviewer");
const { incompleteReview, prepareReview } = require("../../../shared/review/scripts/verdict");

test("an oversized build review gives the author a next step without approving the build", () => {
  const draft = incompleteReview(reviewer, 101, 100);
  const result = prepareReview(draft, { files: [], ownPriorReviews: [], priorComments: [] });
  assert.equal(draft.parsed.event, "COMMENT");
  assert.match(result.body, /Lint Eastwood/);
  assert.match(result.body, /101 bytes/);
  assert.ok(result.body.includes(reviewer.incomplete.action));
});
