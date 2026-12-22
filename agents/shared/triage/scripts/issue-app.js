"use strict";

const { githubClient, githubError, request, TriageError } = require("../../core/scripts/github");
const { allowed } = require("./issue-reader");

function issueAccess(auth, appSlug) {
  if (!appSlug) throw new Error("Expected a GitHub App identity.");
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

module.exports = { issueAccess };
