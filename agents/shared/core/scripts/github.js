"use strict";

const apiVersion = "2026-03-10";
const apiHeaders = { "X-GitHub-Api-Version": apiVersion };

class TriageError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

function githubFetch(url, options) {
  return fetch(url, { ...options, redirect: "error", signal: AbortSignal.timeout(10_000) });
}

function githubError(status, headers) {
  const limited = headers.has("retry-after") || headers.get("x-ratelimit-remaining") === "0";
  return new TriageError(`GitHub returned HTTP ${status}.`, limited ? 429 : status);
}

async function request(path, token, data, method = data ? "POST" : "GET") {
  const headers = {
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
    ...apiHeaders,
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  try {
    const response = await githubFetch(`https://api.github.com/${path}`, {
      method, headers, body: JSON.stringify(data),
    });
    if (!response.ok) throw githubError(response.status, response.headers);
    return await response.json();
  } catch (error) {
    if (error instanceof TriageError) throw error;
    throw new TriageError("Could not verify the GitHub response.");
  }
}

function githubClient(token) {
  return {
    rest: (path, data, method) => request(path, token, data, method),
    async graphql(query, variables) {
      const { data, errors = [] } = await request("graphql", token, { query, variables });
      if (!errors.length && data) return data;
      if (errors.length && errors.every(e => e.type === "NOT_FOUND" && e.path?.join(".") === "repository")) {
        return { repository: null };
      }
      const statuses = { FORBIDDEN: 403, NOT_FOUND: 404, UNPROCESSABLE: 422 };
      const kind = errors[0]?.type;
      const status = errors.every(e => e.type === kind) ? statuses[kind] : undefined;
      throw new TriageError("GitHub did not confirm the GraphQL operation.", status);
    },
  };
}

function pullRequestParams(context) {
  return { ...context.repo, pull_number: context.payload.pull_request.number };
}

function listPullFiles(github, context) {
  return github.paginate(github.rest.pulls.listFiles, { ...pullRequestParams(context), per_page: 100 });
}

module.exports = {
  apiVersion, apiHeaders, TriageError, githubFetch, githubError, request, githubClient, pullRequestParams, listPullFiles,
};
