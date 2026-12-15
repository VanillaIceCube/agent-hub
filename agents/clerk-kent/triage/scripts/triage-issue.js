"use strict";

const { owner, sharedOwners, roboCop } = require("../../../shared/core/scripts/judeverse");
const { TriageError } = require("../../../shared/core/scripts/github");
const { issueAt } = require("../../../shared/triage/scripts/issues");
const { allowed, clerkId, fromClerk, feedbackId, findComment, openIssue, readSource } = require("./issue-access");
const { propose, encode, decode } = require("./classify-issue");
const { feedbackChanges, parentId, planMarker, splitBody } = require("./feedback-tickets");
const { applyDefaults, fillFields } = require("./issue-planning");
const { reconcile } = require("./link-related-issues");
const { sharedParent } = require("./issue-parents");

const account = owner.toLowerCase();
const sharedRepos = sharedOwners.map(slug => `${account}/${slug}`);

function skipAutomation(issue) {
  if (issue.user.id === roboCop.id || issue.user.login === roboCop.login) return true;
  // A renamed Clerk account is still automation, but its feedback identity is unverified.
  return issue.user.id === clerkId && !fromClerk(issue);
}

// Route the opened event before the workflow exposes the App and model credentials.
// Manual runs and queued events still verify the current author and marker in intake.
function routeOpenedIssue(issue) {
  if (skipAutomation(issue)) return "skip";
  if (sharedParent(issue)) return "verify-parent";
  if (fromClerk(issue) && !feedbackId(issue)) return "skip";
  return "triage";
}

async function applyPlan(report, saved, updateSource) {
  const { plan, parent, sisters } = saved;
  report.plan = plan;
  report.selected = parent;
  report.sisters = sisters;
  report.shared = sharedOwners.includes(plan.owner);
  report.legacy = !Object.hasOwn(plan, "owner");
  report.ownerRepo = report.shared ? `${account}/${plan.owner}` : report.source.repo;

  // A declined companion write must not prevent independent fields and links from being saved.
  let retry = false;
  report.step = async (action, run) => {
    try {
      return await run();
    } catch (error) {
      if (!(error instanceof TriageError)) throw error;
      console.warn(`Could not ${action} for ${report.source.repo}#${report.source.number}: ${error.message}`);
      if (!report.feedback || ![401, 403, 404].includes(error.status)) retry = true;
    }
  };
  await report.step("update source", updateSource);
  await report.step("fill source fields", () => fillFields(report));
  await reconcile(report);
  if (retry) throw new TriageError("Some issue updates need to be retried.");
}

async function triageFeedback(report) {
  const { issue, ticket } = report;
  let { marker } = splitBody(issue.body);
  if (!marker && issue.comments) {
    const previous = await findComment(ticket, planMarker);
    marker = previous?.body.split("\n")[0];
  }
  let saved = marker ? decode(marker) : null;
  report.reader = saved && !saved.plan.owner ? ticket.github : await report.access(allowed);
  if (!saved) {
    saved = await propose(report);
    const current = await readSource(report);
    if (!current) return;
    report.issue = current;
  }
  const changes = feedbackChanges(report.issue, saved, marker ? null : encode(saved));
  await applyPlan(report, saved, async () => {
    if (Object.keys(changes).length) await ticket.update(changes);
  });
}

async function triageIssue(report, laneFor) {
  const { source, issue, ticket } = report;
  const marker = `<!-- clerk-kent-intake-v1:${issue.node_id} `;
  const complete = `${marker}complete -->`;
  let comment = await findComment(ticket, marker);
  if (comment?.body.startsWith(complete)) return;
  const lane = await laneFor(issue.node_id);
  report.reader = await report.access(allowed);
  const saved = comment ? decode(comment.body.split("\n")[1]) : await propose(report);
  if (!comment) {
    const body = `${marker}pending -->\n${encode(saved)}\nApplying the issue plan.`;
    comment = await ticket.github.rest(`${ticket.path}/comments`, { body });
  }

  // Re-read after classification so edits made while the model ran take precedence.
  const current = await readSource(report);
  if (!current) return;
  await applyPlan(report, saved, () => applyDefaults(report, current, lane));
  const body = [complete, "Triage complete.", ...report.development].join("\n\n");
  await ticket.github.rest(`repos/${source.repo}/issues/comments/${comment.id}`, { body }, "PATCH");
}

async function intake({ repo, number, model }, { access, laneFor, send }) {
  if (!allowed.includes(repo) || !/^[1-9]\d{0,9}$/.test(number)) throw new Error("Invalid intake source.");
  const source = { repo, number: Number(number) };
  const writer = await access([repo], "write");
  const ticket = issueAt(writer, source);
  const issue = await ticket.read();
  if (!issue?.number || !issue.user?.login || !issue.node_id) throw new TriageError("Could not verify the source issue.");
  if (issue.number !== source.number || !openIssue(issue)) return;
  if (skipAutomation(issue)) return;

  const feedback = fromClerk(issue);
  const reference = feedback ? feedbackId(issue) : parentId(issue.node_id);
  if (!reference) return; // Generated parents must never trigger another classification.
  const report = {
    source, issue, feedback, reference, owner: account, sharedRepos, development: [],
    access, ticket, send, model,
  };
  if (feedback) {
    await laneFor(issue.node_id);
    return triageFeedback(report);
  }
  return triageIssue(report, laneFor);
}

module.exports = { routeOpenedIssue, intake };
