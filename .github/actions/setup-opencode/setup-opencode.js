"use strict";

const path = require("node:path");
const { owner, repositories } = require("../../../agents/shared/core/scripts/judeverse");
const { fetchObjects, installOpenCode, prepareOpenCodeWorkspace } = require("../../../agents/shared/core/scripts/opencode-container");

function callerSnapshot({ GITHUB_REPOSITORY: repository, GITHUB_SHA: head }) {
  const repo = repositories.find(name => repository === owner + "/" + name);
  if (!repo || !/^[a-f0-9]{40}$/.test(head)) throw new Error("Invalid triage snapshot");
  return { repo, head };
}

if (require.main === module) {
  const task = process.env.TASK;
  if (task !== "review" && task !== "triage") throw new Error("Expected review or triage");
  const directory = path.join(process.env.RUNNER_TEMP, "opencode");
  installOpenCode(directory);
  if (task === "triage") {
    const { repo, head } = callerSnapshot(process.env);
    fetchObjects("subject", repo, [head], ["--depth=1"]);
    prepareOpenCodeWorkspace(directory, repo, { head });
  }
}

module.exports = { callerSnapshot };
