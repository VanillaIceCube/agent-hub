"use strict";

const { apiHeaders } = require("../../../shared/core/scripts/github");
const { issueDefaults, octokitIssue, restoreBacklog } = require("../../../shared/triage/scripts/issues");
const { linkIfMissing } = require("../../../shared/triage/scripts/links");
const { alertIssueType } = require("./alert-planning");
const { withLifecycleNote } = require("./alert-tickets");

async function saveAlertIssue(github, repository, existing, { title, body }) {
  const { owner } = repository;
  const issues = github.rest.issues;
  const request = { ...repository, title, body, headers: apiHeaders };
  let issue;
  if (existing) {
    const changes = issueDefaults({ type: alertIssueType }, existing);
    issue = (await issues.update({ ...request, issue_number: existing.number, ...changes })).data;
  } else {
    const defaults = issueDefaults({ type: alertIssueType, owner, lane: "Backlog" });
    issue = (await issues.create({ ...request, ...defaults })).data;
  }

  const params = { ...repository, issue_number: issue.number };
  const ticket = octokitIssue(github, params);
  const isOwner = user => (user.login ?? user) === owner;
  if (!existing && !issue.assignees?.length) {
    // GitHub can omit the requested assignee. A PATCH replaces assignees, so check for edits first.
    const current = await ticket.read();
    if (!issue.node_id || current.node_id !== issue.node_id || current.state !== "open" || current.pull_request) {
      throw new Error("Could not verify the new alert issue before retrying assignment.");
    }
    if (!issue.updated_at || current.updated_at !== issue.updated_at || current.assignees?.length ||
        current.status?.name !== "Backlog") {
      return { issue: current, ticket };
    }
    issue = await ticket.update({ assignees: [owner], status: "Backlog" });
    if (!issue.assignees?.some(isOwner)) throw new Error("Could not assign the new alert issue.");
  } else if (existing && !issue.assignees?.some(isOwner)) {
    // Keep existing assignees on managed alerts.
    issue = (await issues.addAssignees({ ...params, assignees: [owner], headers: apiHeaders })).data;
  }
  if (!existing) await restoreBacklog(issue, ticket);
  return { issue, ticket };
}

function concurrentClose(error) {
  const data = error?.response?.data;
  if (error?.status !== 422 || data?.message !== "Validation Failed" || !Array.isArray(data.errors)) return false;
  if (!data.errors.length) return true;
  const [detail] = data.errors;
  return data.errors.length === 1 && detail?.resource === "Issue" && detail.code === "custom" &&
    detail.message === "This issue was closed by another request. Reload it and try again.";
}

async function closeManagedIssue(github, parameters, expectedBody) {
  const { data: current } = await github.rest.issues.get(parameters);
  const completed = (issue) =>
    issue?.state === "closed" && issue.state_reason === "completed" &&
    issue.body === expectedBody;
  if (completed(current)) return;
  try {
    await github.rest.issues.update({
      ...parameters, state: "closed", state_reason: "completed",
    });
  } catch (error) {
    // Only a state-only PATCH can race another close. Confirm the reason and saved note.
    if (!concurrentClose(error)) throw error;
    let final;
    try {
      ({ data: final } = await github.rest.issues.get(parameters));
    } catch {
      throw error;
    }
    if (!completed(final)) throw error;
  }
}

async function retireAlertIssue(github, repository, stale, replacements) {
  for (const replacement of replacements) {
    await linkIfMissing(github, { id: stale.node_id }, { id: replacement.node_id });
  }
  const numbers = [...replacements].map(issue => issue.number).sort((a, b) => a - b);
  const targets = numbers.map(number => `#${number}`).join(", ");
  const reason = targets
    ? `current alert coverage moved to ${targets}`
    : "none of its source alerts remain open and eligible for this feed";
  const note = `_Closed automatically because ${reason}. The source-alert links above are retained for history._`;
  const parameters = { ...repository, issue_number: stale.number };
  const body = withLifecycleNote(stale.body, note, repository.repo);
  // Save history while the issue is still discoverable on reruns.
  await github.rest.issues.update({ ...parameters, body });
  await closeManagedIssue(github, parameters, body);
}

module.exports = { saveAlertIssue, retireAlertIssue, closeManagedIssue };
