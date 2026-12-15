"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { setTimeout: sleep } = require("node:timers/promises");
const {
  apiHeaders, githubClient, githubError, githubFetch, request, TriageError,
} = require("../../../agents/shared/core/scripts/github");
const { requestResponse } = require("../../../agents/shared/core/scripts/openai");
const { intake, routeOpenedIssue } = require("../../../agents/clerk-kent/triage/scripts/triage-issue");
const { allowed, appSlug } = require("../../../agents/clerk-kent/triage/scripts/issue-access");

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

async function run(env, { access, laneFor = ensureLane, send = requestResponse } = {}, wait = sleep) {
  const source = {
    repo: env.ISSUE_REPOSITORY?.toLowerCase(),
    number: env.ISSUE_NUMBER,
    model: env.TRIAGE_MODEL,
  };
  const apiKey = env.TRIAGE_OPENAI_API_KEY;
  const projectId = env.OPENAI_PROJECT_ID;
  const requestModel = apiKey && projectId ? body => send(body, { apiKey, projectId, timeout: 30_000 }) : null;
  const retry = {};
  const attempt = () => intake(source, { access: access ?? issueAccess(env), laneFor, send: requestModel }, retry);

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
  console.error(error instanceof TriageError ? error.message : "Check the issue number, credentials and repository settings.");
  process.exitCode = 1;
});

module.exports = { issueAccess, routeEvent, run };
