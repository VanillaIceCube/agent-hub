"use strict";

const { execFileSync } = require("node:child_process");

const revision = process.env.WORKFLOW_REVISION;
if (!/^[0-9a-f]{40}$/.test(revision)) {
  throw new Error("Expected the reusable workflow's full commit SHA.");
}

// The checkout starts at AgentHub main, which may have advanced since this run was scheduled.
try {
  execFileSync("git", ["merge-base", "--is-ancestor", revision, "HEAD"], { stdio: "inherit" });
} catch (error) {
  if (error.status !== 1) throw error;
  throw new Error("The reusable workflow commit is outside AgentHub main history.");
}
execFileSync("git", ["switch", "--detach", revision], { stdio: "inherit" });
