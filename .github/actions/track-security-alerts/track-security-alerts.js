"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { digest } = require("../../scripts/metering");
const { writeTask, readDecision } = require("../../scripts/triage-task");
const { collectAlerts, validateFeed } = require("../../../agents/robo-cop/triage/scripts/collect-alerts");
const { groupsFromDraft } = require("../../../agents/robo-cop/triage/scripts/alert-groups");
const { loadIssuePlanning } = require("../../../agents/robo-cop/triage/scripts/alert-planning");
const { synchronizeSecurityAlerts } = require("../../../agents/robo-cop/triage/scripts/sync-security-alerts");
const { sisterRepositories } = require("../../../agents/robo-cop/triage/scripts/link-security-sisters");

function validateConfiguration(env) {
  validateFeed(env.FEED);
  if (!env.ROBOCOP_TOKEN) throw new Error("Missing RoboCop installation token for the selected alert feed");
}

// Never upload scanner payloads, identifiers, paths or remediation prose.
// Only equality within each column is relevant to the grouping decision.
function anonymize(source) {
  const columns = [new Map(), new Map(), new Map()];
  function token(column, value) {
    const values = columns[column];
    if (!values.has(value)) values.set(value, values.size + 1);
    return values.get(value);
  }
  const records = source.alerts.map((item, i) => ({
    index: i + 1, cause: token(0, item.ghsa || item.rule),
    component: token(1, item.package || item.rule), location: token(2, item.manifest || item.location),
  }));
  return { records, inventory: digest(JSON.stringify(source)) };
}

function restoreGroups(source, { evidence, plan }) {
  if (evidence.inventory !== digest(JSON.stringify(source))) throw new Error("Alert inventory changed");
  const groups = plan.groups.map(indices => {
    const items = indices.map(index => source.alerts[index - 1]);
    const components = [...new Set(items.map(item => item.package || item.rule))];
    const label = components.join(", ").replace(/[\r\n]/g, " ").slice(0, 84);
    return { title: "Resolve " + source.feed + " alerts for " + label,
      summary: "Investigate " + items.length + " linked finding(s) affecting " + label + ".",
      recommendation: source.feed === "codeql" ? "Review the reported data flow and rerun CodeQL after correction."
        : "Check each linked advisory, update the affected dependency and verify the resulting lockfile and tests.",
      alert_refs: items.map(item => item.ref) };
  });
  return JSON.stringify({ groups });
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
  const groups = groupsFromDraft(source, draft, core);
  await synchronizeSecurityAlerts({
    issueGithub: github, fields, core, context, source, groups,
    parentNumber: env.ROBOCOP_PARENT_ISSUE, publish: env.PUBLISH === "true",
  });
  if (env.PUBLISH === "true" && groups.length) {
    core.setOutput("sister-repositories", sisterRepositories(context.repo).join(","));
  }
}

module.exports = { restoreGroups, writeSource, reconcile };
