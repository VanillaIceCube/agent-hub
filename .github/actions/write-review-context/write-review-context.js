"use strict";

const path = require("node:path");
const { taskFor } = require("../../scripts/reviewers");
const { writeReviewContext } = require("../../../agents/shared/review/scripts/context");

const { reviewer } = taskFor(path.basename(process.env.CONTEXT_PATH));
if (!reviewer) throw new Error("Expected a PR reviewer.");
writeReviewContext(reviewer, process.env).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
