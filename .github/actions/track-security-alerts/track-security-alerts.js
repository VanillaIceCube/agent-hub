"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { writeTask, readDecision } = require("../../scripts/triage-task");
const { collectAlerts, validateFeed } = require("../../../agents/robo-cop/triage/scripts/collect-alerts");
const { anonymize, restoreGroups, groupsFromDraft } = require("../../../agents/robo-cop/triage/scripts/alert-groups");
const { loadIssuePlanning } = require("../../../agents/robo-cop/triage/scripts/alert-planning");
const { synchronizeSecurityAlerts } = require("../../../agents/robo-cop/triage/scripts/sync-security-alerts");
const { sisterRepositories } = require("../../../agents/robo-cop/triage/scripts/link-security-sisters");

function validateConfiguration(env) {
  validateFeed(env.FEED);
  if (!env.ROBOCOP_TOKEN) throw new Error("Missing RoboCop installation token for the selected alert feed");
}

async function writeSource({ github, context, core }, env = process.env) {
  validateConfiguration(env);
  const planning = await loadIssuePlanning(github, context.repo);
  const source = await collectAlerts(github, context.repo, env.FEED);
  source.alerts.sort((a, b) => a.ref.localeCompare(b.ref));
  const hasAlerts = source.alerts.length > 0;
  if (env.OPERATION === "prepare") {
    if (hasAlerts) writeTask(env, anonymize(source));
    return;
  }
  if (env.OPERATION !== "reconcile" || hasAlerts !== Boolean(env.TASK_DIGEST)) {
    throw new Error("Alert inventory changed");
  }
  const draft = hasAlerts ? restoreGroups(source, readDecision(env)) : null;
  fs.writeFileSync(path.join(env.RUNNER_TEMP, "security-alerts.json"), JSON.stringify({ planning, source, draft }), { flag: "wx" });
}

async function reconcile({ github, context, core }, env = process.env) {
  const { planning: fields, source, draft } = JSON.parse(fs.readFileSync(path.join(env.RUNNER_TEMP, "security-alerts.json"), "utf8"));
  const groups = groupsFromDraft(source, draft);
  await synchronizeSecurityAlerts({
    issueGithub: github, fields, core, context, source, groups,
    parentNumber: env.ROBOCOP_PARENT_ISSUE, publish: env.PUBLISH === "true",
  });
  if (env.PUBLISH === "true" && groups.length) {
    core.setOutput("sister-repositories", sisterRepositories(context.repo).join(","));
  }
}

module.exports = { writeSource, reconcile };
