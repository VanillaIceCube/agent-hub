"use strict";

const { owner, repositoryIds } = require("../../agents/shared/core/scripts/judeverse");
const { pullRequestParams } = require("../../agents/shared/core/scripts/github");

const reviewers = {
  "clerk-kent": require("../../agents/clerk-kent/review/scripts/reviewer"),
  "obi-wan": require("../../agents/obi-wan/review/scripts/reviewer"),
  "lint-eastwood": require("../../agents/lint-eastwood/review/scripts/reviewer"),
  "robo-cop": require("../../agents/robo-cop/review/scripts/reviewer"),
};

function reviewerFor(role) {
  if (!Object.hasOwn(reviewers, role)) throw new Error("Unexpected reviewer.");
  return reviewers[role];
}

// The calling event fixes both revisions. Check the live PR again before any write.
async function revisions({ github, context }) {
  const { repo } = context.repo;
  const expected = context.payload.pull_request;
  const id = repositoryIds[repo];
  const name = owner + "/" + repo;
  if (context.eventName !== "pull_request" || context.repo.owner !== owner || !Number.isSafeInteger(id) ||
      !Number.isSafeInteger(expected?.number) || expected.number < 1 ||
      ![expected.base.sha, expected.head.sha].every(sha => /^[a-f0-9]{40}$/.test(sha))) {
    throw new Error("Expected a JudeVerse pull request and two full revisions.");
  }
  const { data: pr } = await github.rest.pulls.get(pullRequestParams(context));
  if (pr.number !== expected.number || pr.state !== "open" ||
      ![expected.base, expected.head, pr.base, pr.head].every(ref =>
        ref.repo?.id === id && !ref.repo.private && ref.repo.full_name === name)) {
    throw new Error("Only open same-repository PRs are eligible.");
  }
  if (pr.head.sha !== expected.head.sha || pr.base.sha !== expected.base.sha || pr.base.ref !== expected.base.ref) {
    throw new Error("PR revisions changed during review.");
  }
  return { name, id, number: pr.number, base: pr.base.sha, head: pr.head.sha,
    draft: pr.draft, author: pr.user.login, changedFiles: pr.changed_files,
    dependabot: pr.user.login === "dependabot[bot]" && pr.user.type === "Bot" && pr.user.id === 49699333 };
}

module.exports = { reviewerFor, revisions };
