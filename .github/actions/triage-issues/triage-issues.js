"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { setTimeout: sleep } = require("node:timers/promises");
const { apiHeaders, githubFetch, TriageError } = require("../../../agents/shared/core/scripts/github");
const { runTriage } = require("../../../agents/shared/triage/scripts/triage-runner");
const { ClassificationError } = require("../../../agents/clerk-kent/triage/scripts/classify-issue");
const { intake, routeOpenedIssue } = require("../../../agents/clerk-kent/triage/scripts/triage-issue");
const { issueAccess } = require("../../../agents/shared/triage/scripts/issue-app");
const { appSlug } = require("../../../agents/clerk-kent/triage/scripts/issue-access");

function ensureLane(id, options) {
  const { ensureIssueLane } = require(path.resolve("policy/.github/scripts/judeverse-project.js"));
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
function clerkAccess(env) {
  const { createAppAuth } = require("@octokit/auth-app");
  const { request: octokit } = require("@octokit/request");
  const auth = createAppAuth({
    appId: env.ISSUE_APP_ID,
    privateKey: env.ISSUE_PRIVATE_KEY,
    request: octokit.defaults({ headers: apiHeaders, request: { fetch: githubFetch } }),
  });
  return issueAccess(auth, appSlug);
}

async function run(env, { access, laneFor = ensureLane, send = runTriage } = {}, wait = sleep) {
  const source = {
    repo: env.ISSUE_REPOSITORY?.toLowerCase(),
    number: env.ISSUE_NUMBER,
    model: env.TRIAGE_MODEL,
    reasoningEffort: env.TRIAGE_REASONING_EFFORT,
  };
  const apiKey = env.TRIAGE_OPENAI_API_KEY;
  const projectId = env.OPENAI_PROJECT_ID;
  const requestModel = apiKey && projectId ? body =>
    send(body, { role: "clerk-kent", apiKey, projectId }, env) : null;
  const retry = {};
  const attempt = () => intake(source, { access: access ?? clerkAccess(env), laneFor, send: requestModel }, retry);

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
  if (env.OPERATION !== "triage") throw new TriageError("Expected route or triage.");
  await run(env);
}

if (require.main === module) main(process.env).catch(error => {
  console.error(error instanceof TriageError || error instanceof ClassificationError
    ? error.message : "Check the issue number, credentials and repository settings.");
  process.exitCode = 1;
});

module.exports = { clerkAccess, routeEvent, run };
