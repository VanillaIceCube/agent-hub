"use strict";

const { apiHeaders } = require("../../core/scripts/github");
const { issueFieldValues } = require("./fields");

function issueRef(issue) {
  return { repo: issue.repository.nameWithOwner.toLowerCase(), number: issue.number };
}

function issueKey({ repo, number }) {
  return `${repo}#${number}`;
}

function issuePath({ repo, number }) {
  return `repos/${repo}/issues/${number}`;
}

function issueAt(github, target) {
  const path = issuePath(target);
  return {
    github, target, path,
    read: () => github.rest(path),
    update: changes => github.rest(path, changes, "PATCH"),
    fields: issueFieldValues(path, github.rest),
  };
}

// actions/github-script supplies Octokit with an already scoped token.
function octokitIssue(github, issue) {
  const params = { ...issue, headers: apiHeaders };
  return {
    read: async () => (await github.rest.issues.get(params)).data,
    update: async changes => (await github.rest.issues.update({ ...params, ...changes })).data,
    fields: issueFieldValues("repos/{owner}/{repo}/issues/{issue_number}", async (path, body) => {
      const method = body ? "POST" : "GET";
      const response = await github.request(`${method} /${path}`, { ...params, ...body });
      return response.data;
    }),
  };
}

// Omit owner or lane when the agent has no authority to set them.
function issueDefaults({ type, owner, lane }, current = {}) {
  const changes = {};
  if (!current.type) changes.type = type;
  if (owner && !current.assignees?.length) changes.assignees = [owner];
  // Assigning a person without an explicit status can advance Backlog to Todo.
  const status = current.status?.name;
  if (lane === "Backlog" && (!status || (changes.assignees && status === "Backlog"))) {
    changes.status = "Backlog";
  }
  return changes;
}

// GitHub can move an issue to Todo when assigning it. An intervening edit takes precedence.
async function restoreBacklog(assigned, { read, update }, eligible) {
  if (assigned?.status?.category !== "planned" || !assigned.updated_at || !assigned.node_id) return;
  const current = await read();
  if (eligible && !eligible(current)) return;
  if (current?.node_id !== assigned.node_id || current.state !== "open" || current.pull_request) return;
  if (current.updated_at !== assigned.updated_at || current.status?.category !== "planned") return;
  if (current.status.name && current.status.name !== "Todo") return;
  await update({ status: "Backlog" });
}

module.exports = { issueRef, issueKey, issuePath, issueAt, octokitIssue, issueDefaults, restoreBacklog };
