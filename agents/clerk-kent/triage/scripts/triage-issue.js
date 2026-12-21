"use strict";

const { owner, sharedOwners, roboCop } = require("../../../shared/core/scripts/judeverse");
const { TriageError } = require("../../../shared/core/scripts/github");
const { issueAt, issueKey, issueRef } = require("../../../shared/triage/scripts/issues");
const { allowed, clerkId, fromClerk, feedbackId, findComment, openIssue, readIssue, readSource } = require("./issue-access");
const { search, candidate, limit } = require("./issue-candidates");
const { propose, encode, decode, question } = require("./classify-issue");
const { hash, feedbackChanges, parentId, planMarker, splitBody } = require("./feedback-tickets");
const { applyDefaults, fillFields } = require("./issue-planning");
const { reconcile } = require("./link-related-issues");
const { sharedParent, recentIssues } = require("./issue-parents");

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

async function savedFeedback(issue, ticket) {
  let { marker } = splitBody(issue.body);
  if (!marker && issue.comments) marker = (await findComment(ticket, planMarker))?.body.split("\n")[0];
  return marker ? decode(marker) : null;
}

async function triageFeedback(report) {
  const { issue, ticket } = report;
  const previous = await savedFeedback(issue, ticket);
  let saved = previous;
  report.reader = saved && !saved.plan.owner ? ticket.github : await report.access(allowed);
  if (!saved) {
    saved = await propose(report);
    const current = await readSource(report);
    if (!current) return;
    report.issue = current;
  }
  const changes = feedbackChanges(report.issue, saved, previous ? null : encode(saved));
  await applyPlan(report, saved, async () => {
    if (Object.keys(changes).length) await ticket.update(changes);
  });
}

async function triageIssue(report, laneFor, retry) {
  const lane = await laneFor(report.issue.node_id);
  report.reader = await report.access(allowed);
  // The action retries one issue in this process. Keep the plan off the reporter's ticket.
  if (retry.nodeId !== report.issue.node_id) {
    retry.saved = await propose(report);
    retry.nodeId = report.issue.node_id;
  }

  // Re-read after classification so edits made while the model ran take precedence.
  const current = await readSource(report);
  if (!current) return;
  await applyPlan(report, retry.saved, () => applyDefaults(report, current, lane));
}

function intakeSource({ repo, number }) {
  if (!allowed.includes(repo) || !/^[1-9]\d{0,9}$/.test(number)) throw new Error("Invalid intake source.");
  return { repo, number: Number(number) };
}

async function intake({ repo, number }, { access, laneFor, decide, expected }, retry = {}) {
  const source = intakeSource({ repo, number });
  const writer = await access([repo], "write");
  const ticket = issueAt(writer, source);
  const issue = await ticket.read();
  if (!issue?.number || !issue.user?.login || !issue.node_id) throw new TriageError("Could not verify the source issue.");
  if (issue.number !== source.number || !openIssue(issue)) return;
  if (skipAutomation(issue)) return;

  if (expected && !retry.checked && (expected.node !== issue.node_id || expected.body !== hash(issue.body || "") ||
      expected.title !== hash(issue.title))) throw new TriageError("Issue changed during classification.");
  retry.checked = true;
  const feedback = fromClerk(issue);
  const reference = feedback ? feedbackId(issue) : parentId(issue.node_id);
  if (!reference) return; // Generated parents must never trigger another classification.
  const report = {
    source, issue, feedback, reference, owner: account, sharedRepos,
    access, ticket, decide, choices: expected?.input.candidates,
  };
  if (feedback) {
    await laneFor(issue.node_id);
    return triageFeedback(report);
  }
  return triageIssue(report, laneFor, retry);
}

// Gather choices before the model runs. A later lookup can only select a record
// that was present in this snapshot and is still eligible in the live search.
async function prepareIssue(target, access) {
  const source = intakeSource(target);
  const ticket = issueAt(await access([source.repo]), source);
  const issue = await ticket.read();
  if (issue.number !== source.number || !issue.node_id || !issue.user?.login) throw new TriageError("Invalid source issue.");
  if (!openIssue(issue) || routeOpenedIssue(issue) !== "triage") return;
  const feedback = fromClerk(issue);
  let saved;
  if (feedback) {
    saved = await savedFeedback(issue, ticket);
    if (saved && (!saved.plan.owner || saved.plan.owner === "product")) return { replay: true };
  }
  const reader = await access(allowed);
  const report = { source, issue, reader, feedback, reference: feedbackId(issue) };
  const current = await readIssue(report, source);
  if (!current) return;
  const choices = new Map((await search(reader, source, issue)).map(item => [issueKey(item), item]));
  const add = (repo, item) => {
    const key = issueKey({ repo, number: item.number });
    if (key !== issueKey(source) && !choices.has(key)) choices.set(key, candidate(repo, item));
  };
  const since = Date.parse(issue.created_at) - 86_400_000;
  if (!Number.isFinite(since)) throw new TriageError("Invalid issue date.");
  for (const slug of sharedOwners) {
    const repo = owner.toLowerCase() + "/" + slug;
    if ((await reader.rest("repos/" + repo)).visibility !== "public") throw new Error("Public evidence required");
    const recent = await recentIssues(reader, repo, since);
    for (const item of recent.filter(openIssue).slice(0, limit)) add(repo, item);
  }
  const parent = current.parent ? issueRef(current.parent) : saved?.parent;
  if (parent) {
    const existing = await readIssue(report, parent);
    for (const child of existing?.subIssues.nodes.slice(0, limit) || []) {
      const target = issueRef(child);
      const item = await readIssue(report, target);
      if (item) add(target.repo, item);
    }
  }
  return { node: issue.node_id, number: issue.number, body: hash(issue.body || ""), title: hash(issue.title),
    input: question(report, [...choices.values()], saved?.plan.owner || null) };
}

function classifier({ evidence, plan }, target) {
  const { candidates, source } = evidence.input;
  if (source !== target.repo || evidence.number !== Number(target.number)) {
    throw new Error("Foreign issue");
  }
  return input => {
    const match = index => {
      if (!index) return 0;
      const original = candidates[index - 1];
      const found = input.candidates.find(item => issueKey(item) === issueKey(original) &&
        item.title === original.title && item.excerpt === original.excerpt);
      return found?.index || 0;
    };
    if (input.source !== source) throw new Error("Mismatched issue source");
    if (input.shared_owner_hint && input.candidates.some(item => !candidates.some(c =>
      issueKey(c) === issueKey(item) && c.title === item.title && c.excerpt === item.excerpt))) {
      throw new Error("Related work changed. Refresh issue evidence before writing.");
    }
    const parent = match(plan.parent);
    const sisters = plan.sisters.map(match).filter(Boolean);
    if (!input.shared_owner_hint && ((plan.parent && !parent) || sisters.length !== plan.sisters.length)) {
      throw new Error("Unverified issue selection");
    }
    return { ...plan, parent, sisters };
  };
}

module.exports = { routeOpenedIssue, intake, prepareIssue, classifier };
