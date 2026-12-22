"use strict";

const { alertRefsFromBody, managedFeedFromBody, markerFor } = require("./alert-tickets");
const { alertFeeds, openAlerts } = require("../../../shared/triage/scripts/collect-alerts");
const { owner, repositories, roboCop } = require("../../../shared/core/scripts/judeverse");
const { issueKey } = require("../../../shared/triage/scripts/issues");
const { linkedBothWays, linkIfMissing } = require("../../../shared/triage/scripts/links");

function sisterRepositories(caller) {
  return caller.owner === owner && repositories.includes(caller.repo) ? repositories : [];
}

function ticketSources(issue, repo, feed, local) {
  if (issue.pull_request || !issue.body || !issue.node_id || issue.state !== "open") return [];
  const prefix = `https://github.com/${owner}/${repo}/security/`;
  const managed = managedFeedFromBody(issue.body, repo);
  if (!managed) {
    // An owner-filed CodeQL counterpart can be a peer, never a managed ticket.
    if (local || feed !== "codeql" || issue.user?.login !== owner) return [];
    const urls = issue.body.match(/https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/security\/code-scanning\/[1-9]\d*(?=[)\s]|$)/g) ?? [];
    return urls.length === 1 && urls[0].startsWith(prefix) ? urls : [];
  }
  if (issue.user?.login !== roboCop.login) return [];
  const dependencyPeer = !local && feed !== "codeql" && managed !== "codeql" && alertFeeds.has(managed);
  if (managed !== feed && !dependencyPeer) return [];

  const refs = alertRefsFromBody(issue.body);
  if (!issue.body.includes(markerFor(managed, refs, repo))) return [];
  const urls = [];
  for (const ref of refs) {
    const [kind, number] = ref.split(":");
    if (kind !== (feed === "codeql" ? "code-scanning" : "dependabot")) continue;
    const url = `${prefix}${kind}/${number}`;
    if (issue.body.includes(`[${ref}](${url})`)) urls.push(url);
  }
  return urls;
}

function dependencyKey(alert) {
  const advisory = alert.security_advisory?.ghsa_id;
  const { name, ecosystem } = alert.dependency?.package ?? {};
  if (!/^GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/i.test(advisory) ||
      !name?.trim() || !ecosystem?.trim()) return null;
  return JSON.stringify([advisory.toUpperCase(), ecosystem, name]);
}

async function codeqlKey(github, repo, alert, blobs) {
  const rule = alert.rule?.id;
  const { commit_sha: commit, location } = alert.most_recent_instance ?? {};
  const { path, start_line, start_column, end_line, end_column } = location ?? {};
  const range = [start_line, start_column, end_line, end_column];
  if (alert.tool?.name !== "CodeQL" || !rule || !path || !/^[a-f0-9]{40}$/.test(commit) ||
      !range.every(value => Number.isSafeInteger(value) && value > 0)) return null;

  // Resolve the exact scanned blob, even if the branch has advanced since the scan.
  const expression = `${commit}:${path}`;
  if (!blobs.has(expression)) {
    const { repository } = await github.graphql(
      `query($owner: String!, $repo: String!, $expression: String!) {
        repository(owner: $owner, name: $repo) {
          object(expression: $expression) { ... on Blob { oid } }
        }
      }`, { owner, repo, expression },
    );
    blobs.set(expression, repository?.object?.oid);
  }
  const oid = blobs.get(expression);
  return /^[a-f0-9]{40}$/.test(oid) ? JSON.stringify([rule, path, ...range, oid]) : null;
}

async function ticketsWithEvidence(github, repo, feed, local) {
  const params = { owner, repo, state: "open", per_page: 100 };
  const issues = await github.paginate(github.rest.issues.listForRepo, params);
  const candidates = issues.map(issue => ({ issue, urls: ticketSources(issue, repo, feed, local) }))
    .filter(candidate => candidate.urls.length);
  if (!candidates.length) return [];

  const alerts = await openAlerts(github, { owner, repo }, feed);
  const byUrl = new Map(alerts.map(alert => [alert.html_url, alert]));
  const blobs = new Map();
  const tickets = [];
  for (const { issue, urls } of candidates) {
    const keys = new Set();
    for (const url of urls) {
      const alert = byUrl.get(url);
      if (!alert) continue;
      if (issue.user.login === owner) {
        const path = alert.most_recent_instance?.location?.path;
        if (!path || !issue.body.includes(path)) continue;
      }
      const key = feed === "codeql" ? await codeqlKey(github, repo, alert, blobs) : dependencyKey(alert);
      if (key) keys.add(key);
    }
    if (keys.size) tickets.push({ id: issue.node_id, repo, number: issue.number, keys });
  }
  return tickets;
}

async function findSisters({ github, context, feed }) {
  const roster = sisterRepositories(context.repo);
  if (!roster.length || !alertFeeds.has(feed)) return null;
  const caller = context.repo.repo;
  const local = await ticketsWithEvidence(github, caller, feed, true);
  if (!local.length) return null;

  const targets = new Set([caller]);
  const pairs = [];
  for (const repo of roster) {
    if (repo === caller) continue;
    const peers = await ticketsWithEvidence(github, repo, feed, false);
    for (const issue of local) {
      for (const peer of peers) {
        if (issue.keys.isDisjointFrom(peer.keys)) continue;
        if (await linkedBothWays(github, issue, peer)) continue;
        targets.add(repo);
        pairs.push({ left: issue.id, right: peer.id, label: `${issueKey(issue)} and ${issueKey(peer)}` });
      }
    }
  }
  return pairs.length ? { repositories: [...targets], pairs } : null;
}

async function linkSisters({ github, core, pairs }) {
  for (const { left, right, label } of pairs) {
    if (!await linkIfMissing(github, { id: left }, { id: right }, { label })) continue;
    core.info(`Verified sister link between ${label}.`);
  }
}

module.exports = { sisterRepositories, findSisters, linkSisters };
