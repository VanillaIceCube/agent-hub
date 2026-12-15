"use strict";

const { TriageError } = require("../../../shared/core/scripts/github");
const { loadIssueFields, missingFields } = require("../../../shared/triage/scripts/fields");
const { issueAt, issueDefaults, issueKey, issueRef, restoreBacklog } = require("../../../shared/triage/scripts/issues");
const { openIssue, readSource } = require("./issue-access");
const { managed, marker } = require("./issue-parents");

async function applyDefaults(report, current, lane) {
  const { ticket, owner, plan } = report;
  const defaults = { type: plan.type, owner, lane };
  const changes = issueDefaults(defaults, current);
  if (!Object.keys(changes).length) return;
  const updated = await ticket.update(changes);
  const backlog = lane === "Backlog" && (!current.status?.name || current.status.name === "Backlog");
  if (changes.assignees && backlog) {
    await restoreBacklog(updated, ticket, openIssue);
  }
  const confirmed = await ticket.read();
  if (Object.keys(issueDefaults(defaults, confirmed)).length) throw new TriageError("Could not confirm issue defaults.");
}

async function fillFields(report, ticket = report.ticket) {
  const [owner, repo] = ticket.target.repo.split("/");
  const fields = await loadIssueFields(ticket.github, { owner, repo });
  const current = await ticket.fields.read();
  const missing = missingFields(fields, current, {
    Priority: report.plan.priority,
    Domain: report.plan.domain,
    Size: report.plan.size,
  });
  if (!missing.length) return;

  if (issueKey(ticket.target) === issueKey(report.source)) {
    if (!await readSource(report)) return;
  } else if (!managed(await ticket.read(), report.reference)) return;
  await ticket.fields.write(missing);
}

async function finishParent(report, parent) {
  if (!parent.body?.trimEnd().endsWith(marker(report.reference))) return;
  const target = issueRef(parent);
  const github = await report.access([target.repo], "write");
  const ticket = issueAt(github, target);
  let issue = await ticket.read();
  if (!managed(issue, report.reference)) return;
  if (!issue.type) {
    await ticket.update({ type: report.plan.type });
    issue = await ticket.read();
    if (!issue.type) throw new TriageError("Could not confirm parent type.");
  }
  if (issue.created_at === issue.updated_at) {
    await restoreBacklog(issue, ticket, openIssue);
    issue = await ticket.read();
  }
  if (!issue.status?.name) {
    await ticket.update({ status: "Backlog" });
    if ((await ticket.read()).status?.name !== "Backlog") throw new TriageError("Could not confirm parent status.");
  }
  await fillFields(report, ticket);
}

module.exports = { applyDefaults, fillFields, finishParent };
