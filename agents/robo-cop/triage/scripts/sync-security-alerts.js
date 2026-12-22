"use strict";

const { apiHeaders } = require("../../../shared/core/scripts/github");
const { attachIfMissing } = require("../../../shared/triage/scripts/parents");
const { linkIfMissing } = require("../../../shared/triage/scripts/links");
const { validateFeed } = require("../../../shared/triage/scripts/collect-alerts");
const { planReconciliation, validateGroups } = require("./alert-groups");
const { alertRefsFromBody, buildIssueBody, managedFeedFromBody } = require("./alert-tickets");
const { saveAlertIssue, retireAlertIssue } = require("./alert-lifecycle");
const { updateAlertFields } = require("./alert-planning");

async function syncIssueRelationships(github, issue, parentId, otherFeedIssues, alerts) {
  if (parentId) await attachIfMissing(github, parentId, issue.node_id);

  const alertRefs = new Set(alerts.map(alert => alert.ref));
  const targets = new Map();
  for (const other of otherFeedIssues) {
    if (alertRefsFromBody(other.body).some(ref => alertRefs.has(ref))) {
      targets.set(other.node_id, {});
    }
  }
  // An alert can still point to a closed tracking issue.
  for (const url of new Set(alerts.flatMap(alert => alert.trackingIssues ?? []))) {
    if (url === issue.html_url) continue;
    const { resource } = await github.graphql(
      `query($url: URI!) { resource(url: $url) { ... on Issue { id } } }`, { url },
    );
    if (!resource?.id) throw new Error(`Cannot read the issue tracking this CodeQL alert: ${url}`);
    targets.set(resource.id, { allowClosedTarget: true });
  }
  for (const [id, options] of targets) {
    await linkIfMissing(github, { id: issue.node_id }, { id }, options);
  }
}

async function synchronizeSecurityAlerts({
  issueGithub,
  fields,
  core,
  context,
  source,
  groups,
  parentNumber,
  publish = false,
}) {
  const { owner, repo } = context.repo;
  validateFeed(source.feed);
  validateGroups(source, groups);

  const openIssues = await issueGithub.paginate(issueGithub.rest.issues.listForRepo, {
    owner, repo, state: "open", per_page: 100, headers: apiHeaders,
  });
  const plan = planReconciliation({ repo, feed: source.feed, groups, issues: openIssues });
  const updated = plan.assignments.filter(({ existingIssue }) => existingIssue).length;
  const created = plan.assignments.length - updated;
  const closed = plan.staleIssues.length;
  const totals = { created, updated, closed };
  if (!plan.assignments.length && !closed) {
    core.info(`No open ${source.feed} alerts or managed issues to reconcile.`);
    return totals;
  }
  let parentId;
  if (parentNumber && plan.assignments.length) {
    if (!/^[1-9]\d*$/.test(parentNumber)) throw new Error("Expected a positive RoboCop parent issue number.");
    const { data: parent } = await issueGithub.rest.issues.get({ owner, repo, issue_number: Number(parentNumber) });
    if (parent.pull_request || managedFeedFromBody(parent.body, repo)) {
      throw new Error("The configured RoboCop parent must be a separate tracking issue.");
    }
    parentId = parent.node_id;
  }

  if (!publish) {
    core.info(`Preview ${owner}/${repo} ${source.feed}: ${created} issue(s) to create, ${updated} to update, ${closed} to close.`);
    return totals;
  }

  const alertByRef = new Map(source.alerts.map(alert => [alert.ref, alert]));
  const otherFeedIssues = openIssues.filter(issue => {
    const feed = managedFeedFromBody(issue.body, repo);
    return !issue.pull_request && feed && feed !== source.feed;
  });
  const canonicalByRef = new Map();

  for (const { group, existingIssue } of plan.assignments) {
    const body = buildIssueBody(source.feed, group, alertByRef, repo);
    const { issue, ticket } = await saveAlertIssue(issueGithub, context.repo, existingIssue, { title: group.title, body });
    const alerts = group.alert_refs.map(ref => alertByRef.get(ref));
    await updateAlertFields(ticket.fields, fields, { feed: source.feed, alerts, repo });
    await syncIssueRelationships(issueGithub, issue, parentId, otherFeedIssues, alerts);
    for (const ref of group.alert_refs) canonicalByRef.set(ref, issue);
    core.info(
      `${existingIssue ? "Updated" : "Created"} issue #${issue.number} for ${group.alert_refs.length} alert(s).`,
    );
  }

  for (const staleIssue of plan.staleIssues) {
    const replacements = new Set(staleIssue.alert_refs.map(ref => canonicalByRef.get(ref)).filter(Boolean));
    await retireAlertIssue(issueGithub, context.repo, staleIssue, replacements);
    core.info(`Closed superseded or empty managed issue #${staleIssue.number}.`);
  }

  return totals;
}

module.exports = { synchronizeSecurityAlerts };
