"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { collect } = require("../../../agents/shared/review/scripts/discussion");

async function writePriorReviewContext({ github, context, core, personaName, appSlug, outputPath }) {
  const payload = await collect({ github, context, core, personaName, appSlug });
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, JSON.stringify(payload));
  core.info('Prior discussion evidence: ' + JSON.stringify({
    status: payload.status,
    head_sha: payload.head_sha,
    own_reviews: payload.prior_reviews.length,
    human_reviews: payload.human_reviews.length,
    human_replies: payload.replies_to_prior_findings.length,
    truncated: payload.truncated,
  }));
}

module.exports = { writePriorReviewContext };
