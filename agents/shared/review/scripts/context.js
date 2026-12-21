"use strict";

const fs = require("node:fs");
const path = require("node:path");

function saveEvidence(env, filename, evidence) {
  fs.writeFileSync(path.join(env.RUNNER_TEMP, filename), JSON.stringify(evidence, null, 2));
}

module.exports = { saveEvidence };
