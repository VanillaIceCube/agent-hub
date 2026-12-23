"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { modelSettings } = require("../../../agents/shared/core/scripts/openai");
const { collectAlerts, validateFeed } = require("../../../agents/shared/triage/scripts/collect-alerts");
const { groupsFromDraft } = require("../../../agents/robo-cop/triage/scripts/alert-groups");
const { loadIssuePlanning } = require("../../../agents/robo-cop/triage/scripts/alert-planning");
const { synchronizeSecurityAlerts } = require("../../../agents/robo-cop/triage/scripts/sync-security-alerts");
const { sisterRepositories } = require("../../../agents/robo-cop/triage/scripts/link-security-sisters");

function validateConfiguration(env) {
  validateFeed(env.FEED);
  if (!env.ROBOCOP_TOKEN) throw new Error("Missing RoboCop installation token for the selected alert feed");
  const { model, reasoning } = modelSettings(env.MODEL, env.REASONING_EFFORT);
  return { model, reasoning_effort: reasoning.effort };
}

async function writeSource({ github, context, core }, env = process.env) {
  const config = validateConfiguration(env);
  const planning = await loadIssuePlanning(github, context.repo);
  fs.writeFileSync(path.join(env.RUNNER_TEMP, "security-alert-planning.json"), JSON.stringify(planning));
  const source = await collectAlerts(github, context.repo, env.FEED);
  fs.writeFileSync(path.join(env.RUNNER_TEMP, "security-alerts.json"), JSON.stringify(source));
  for (const [key, value] of Object.entries(config)) core.setOutput(key, value);
  core.setOutput("has_alerts", String(source.alerts.length > 0));
  core.info(`Found ${source.alerts.length} open ${source.feed} alert(s).`);
}

async function reconcile({ github, context, core }, env = process.env) {
  const fields = JSON.parse(fs.readFileSync(path.join(env.RUNNER_TEMP, "security-alert-planning.json"), "utf8"));
  const source = JSON.parse(fs.readFileSync(path.join(env.RUNNER_TEMP, "security-alerts.json"), "utf8"));
  const groups = groupsFromDraft(source, env.LLM_OUTPUT, core);
  await synchronizeSecurityAlerts({
    issueGithub: github, fields, core, context, source, groups,
    parentNumber: env.ROBOCOP_PARENT_ISSUE, publish: env.PUBLISH === "true",
  });
  if (env.PUBLISH === "true" && groups.length) {
    core.setOutput("sister-repositories", sisterRepositories(context.repo).join(","));
  }
}

module.exports = { validateConfiguration, writeSource, reconcile };
