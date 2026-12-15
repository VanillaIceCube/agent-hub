"use strict";

const fs = require("node:fs");
const path = require("node:path");

function saveEvidence(env, filename, evidence) {
  fs.writeFileSync(path.join(env.RUNNER_TEMP, filename), JSON.stringify(evidence, null, 2));
}

// Write evidence incrementally. A changed file can end partway through a UTF-8 character.
async function writeReviewContext(reviewer, env) {
  const { CONTEXT_PATH, PRIOR_REVIEWS_PATH, DIFF_PATH } = env;
  const file = fs.openSync(CONTEXT_PATH, "w");
  const write = chunk => fs.writeFileSync(file, chunk);
  try {
    await reviewer.writeEvidence(write, env);
    write(`\n=== PRIOR ${reviewer.name.toUpperCase()} REVIEWS ===\n`);
    write(fs.readFileSync(PRIOR_REVIEWS_PATH));
    write("\n=== LINE-NUMBERED PULL REQUEST DIFF ===\n");
    write(fs.readFileSync(DIFF_PATH));
  } finally {
    fs.closeSync(file);
  }
}

module.exports = { saveEvidence, writeReviewContext };
