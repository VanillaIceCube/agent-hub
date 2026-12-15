"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { probeReadEvidence } = require("../../review/scripts/checks");

test("actual read-evidence probe exposes permission outcomes without raw errors or writes", async () => {
  const context = { repo: { owner: "owner", repo: "app" }, payload: { pull_request: { head: { sha: "current" }, base: { ref: "main" } } } };
  const readable = async () => ({ data: {} });
  const readGithub = { rest: {
    checks: { listForRef: readable },
    repos: { getCombinedStatusForRef: readable, getBranchRules: readable },
  } };
  const reports = [];
  const result = await probeReadEvidence({
    readGithub, context,
    core: { info: text => reports.push(text), warning() {} },
  });
  assert.deepEqual(result, { checks: "readable", statuses: "readable", branch_rules: "readable" });
  readGithub.rest.repos.getBranchRules = async () => {
    throw Object.assign(new Error("private-token"), { status: 403 });
  };
  const denied = await probeReadEvidence({
    readGithub, context,
    core: { info: text => reports.push(text), warning() {} },
  });
  assert.equal(denied.branch_rules, "unavailable_http_403");
  assert.doesNotMatch(reports.join(" "), /private-token/);
});
