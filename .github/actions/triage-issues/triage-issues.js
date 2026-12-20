"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { setTimeout: sleep } = require("node:timers/promises");
const {
  apiHeaders, githubClient, githubError, githubFetch, request, TriageError,
} = require("../../../agents/shared/core/scripts/github");
const { writeTask, readDecision } = require("../../scripts/triage-task");
const { issueAt, issueKey, issueRef } = require("../../../agents/shared/triage/scripts/issues");
const { sharedOwners, owner } = require("../../../agents/shared/core/scripts/judeverse");
const { question, decode } = require("../../../agents/clerk-kent/triage/scripts/classify-issue");
const { recentIssues } = require("../../../agents/clerk-kent/triage/scripts/issue-parents");
const { hash, splitBody, planMarker } = require("../../../agents/clerk-kent/triage/scripts/feedback-tickets");
const { search, candidate, limit } = require("../../../agents/clerk-kent/triage/scripts/issue-candidates");
const { intake, routeOpenedIssue } = require("../../../agents/clerk-kent/triage/scripts/triage-issue");
const { allowed, appSlug, openIssue, fromClerk, findComment, readIssue, feedbackId } = require("../../../agents/clerk-kent/triage/scripts/issue-access");

function ensureLane(id, options) {
  const { ensureIssueLane } = require(path.resolve("policy/.github/actions/judeverse-project/judeverse-project.js"));
  try {
    return ensureIssueLane(id, options).lane;
  } catch {
    throw new TriageError("Could not confirm the issue's project status.");
  }
}

function routeEvent(event, laneFor = ensureLane) {
  if (event.action !== "opened") return false;
  const { issue } = event;
  const route = routeOpenedIssue(issue);
  if (route === "verify-parent") laneFor(issue.node_id, { verifyStatus: true });
  return route === "triage";
}

// Routing runs before dependencies are installed or App credentials are available.
function issueAccess(env) {
  const { createAppAuth } = require("@octokit/auth-app");
  const { request: octokit } = require("@octokit/request");
  const auth = createAppAuth({
    appId: env.ISSUE_APP_ID,
    privateKey: env.ISSUE_PRIVATE_KEY,
    request: octokit.defaults({ headers: apiHeaders, request: { fetch: githubFetch } }),
  });
  let installationId;

  return async (repos, permission = "read") => {
    const names = [...new Set(repos)].sort();
    if (!names.length || !names.every(name => allowed.includes(name)) ||
        !["read", "write"].includes(permission) || (permission === "write" && names.length > 2)) {
      throw new Error("Invalid issue token scope.");
    }
    if (!installationId) {
      const app = await auth({ type: "app" });
      const installation = await request(`repos/${names[0]}/installation`, app.token);
      if (installation.app_slug !== appSlug || !Number.isSafeInteger(installation.id) || installation.id < 1) {
        throw new TriageError("Unexpected GitHub App.");
      }
      installationId = installation.id;
    }
    const { token } = await auth({
      type: "installation", installationId, permissions: { issues: permission },
      repositoryNames: names.map(name => name.split("/")[1]),
    }).catch(error => {
      if (error.response) throw githubError(error.status, new Headers(error.response.headers));
      throw new TriageError("Could not obtain a GitHub installation token.");
    });
    if (!token) throw new TriageError("Missing GitHub installation token.");
    const github = githubClient(token);
    if (permission === "write") {
      for (const name of names) {
        const repo = await github.rest(`repos/${name}`);
        if (repo.visibility !== "public") throw new TriageError("Only public repositories can receive issue updates.");
      }
    }
    return github;
  };
}

// Gather choices before the model runs. A later lookup can only select a record
// that was present in this snapshot and is still eligible in the live search.
async function prepare(env, access = issueAccess(env)) {
  const source = { repo: env.ISSUE_REPOSITORY.toLowerCase(), number: Number(env.ISSUE_NUMBER) };
  if (!allowed.includes(source.repo) || !/^[1-9]\d{0,9}$/.test(env.ISSUE_NUMBER)) throw new Error("Invalid intake source.");
  const ticket = issueAt(await access([source.repo]), source);
  const issue = await ticket.read();
  if (issue.number !== source.number || !issue.node_id || !issue.user?.login) throw new TriageError("Invalid source issue.");
  if (!openIssue(issue) || routeOpenedIssue(issue) !== "triage") return;
  const feedback = fromClerk(issue);
  let saved;
  if (feedback) {
    let { marker } = splitBody(issue.body);
    if (!marker && issue.comments) marker = (await findComment(ticket, planMarker))?.body.split("\n")[0];
    if (marker) saved = decode(marker);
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

function classifier({ evidence, plan }, env) {
  const { candidates, source } = evidence.input;
  if (source !== env.ISSUE_REPOSITORY.toLowerCase() || evidence.number !== Number(env.ISSUE_NUMBER)) {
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

async function run(env, { access, laneFor = ensureLane, decide, expected } = {}, wait = sleep) {
  const source = { repo: env.ISSUE_REPOSITORY?.toLowerCase(), number: env.ISSUE_NUMBER };
  const retry = {};
  const attempt = () => intake(source, { access: access ?? issueAccess(env), laneFor, decide, expected }, retry);

  for (const delay of [15_000, 60_000]) {
    try {
      return await attempt();
    } catch (error) {
      if (!(error instanceof TriageError)) throw error;
      console.warn(`${error.message} Retrying in ${delay / 1000}s.`);
      await wait(delay);
    }
  }
  await attempt();
}

async function main(env) {
  if (env.OPERATION === "route") {
    const event = JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH, "utf8"));
    fs.appendFileSync(env.GITHUB_OUTPUT, `triage=${routeEvent(event)}\n`);
    return;
  }
  if (env.OPERATION === "prepare") {
    const evidence = await prepare(env);
    if (!evidence) return;
    if (!evidence.replay) writeTask(env, evidence);
    fs.appendFileSync(env.GITHUB_OUTPUT, "route=" + (evidence.replay ? "replay" : "draft") + "\n");
    return;
  }
  if (env.OPERATION !== "triage") throw new TriageError("Expected route, prepare or triage.");
  if (env.TASK_DIGEST) {
    const result = readDecision(env);
    await run(env, { decide: classifier(result, env), expected: result.evidence });
  } else {
    await run(env, { decide: () => { throw new Error("No verified classification"); } });
  }
}

if (require.main === module) main(process.env).catch(error => {
  console.error(error instanceof TriageError ? error.message : "Check the issue number, credentials and repository settings.");
  process.exitCode = 1;
});

module.exports = { prepare, classifier, issueAccess, routeEvent, run };
