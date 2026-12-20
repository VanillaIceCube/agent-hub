"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const reviewer = require("../../review/scripts/reviewer");
const { renderReviewBody } = require("../../../shared/review/scripts/verdict");

test("build findings keep failure evidence and next steps distinct", () => {
  const result = renderReviewBody({ reviewer, summary: "Tests failed.", findings: ["Missing fixture"],
    evidence: ["Unit test 12"], actions: ["Seed the fixture"] });
  assert.match(result, /Lint Eastwood.*Build findings.*Missing fixture.*Check evidence.*Unit test 12.*Fix.*Seed the fixture/s);
});
