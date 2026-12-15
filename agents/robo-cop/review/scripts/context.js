"use strict";

const fs = require("node:fs");

module.exports = function writeEvidence(write, env) {
  write("=== SECURITY EVIDENCE ===\n");
  write(fs.readFileSync(env.EVIDENCE_PATH));
};
