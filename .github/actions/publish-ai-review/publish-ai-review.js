"use strict";

const { reviewerFor, revisions } = require("../../scripts/review-context");
const { listPullFiles, pullRequestParams } = require("../../../agents/shared/core/scripts/github");
const { changeBlocks } = require("../../../agents/shared/review/scripts/parse-diff");
const { validateVerdict } = require("../../../agents/shared/review/scripts/validate-verdict");

const reviewStates = {
  APPROVE: "APPROVED",
  COMMENT: "COMMENTED",
  REQUEST_CHANGES: "CHANGES_REQUESTED",
};

async function report(client, env) {
  const { github, context, core } = client;
  const { name, assess } = reviewerFor(env.REVIEWER);
  const { review, details, failure } = validateVerdict(env.REVIEW, {
    eligible: env.ELIGIBLE === "true", major: env.MAJOR === "true", assess,
  });
  const pr = await revisions(client);
  if (review.findings.length) {
    const files = await listPullFiles(github, context);
    const added = new Map();
    for (const file of files) {
      const lines = new Set();
      for (const block of changeBlocks(file.patch)) {
        for (const line of block.added) lines.add(line.line);
      }
      added.set(file.filename, lines);
    }
    for (const finding of review.findings) {
      if (!added.get(finding.path)?.has(finding.line)) throw new Error("Finding is outside the verified PR additions.");
    }
  }

  if (review.findings.length && env.PUBLISH !== "true") await revisions(client);
  const json = JSON.stringify(review, null, 2).replace(/^/gm, "    ");
  await core.summary.addHeading(name + (env.PUBLISH === "true" ? " review" : " dry run"))
    .addRaw(`\n${pr.name}#${pr.number} · ${pr.base} → ${pr.head}\n\n${json}\n`).write();
  if (failure) return core.setFailed(failure);

  if (env.PUBLISH === "true") {
    const login = env.APP_SLUG + "[bot]";
    if (!/^[a-z0-9][a-z0-9-]*$/.test(env.APP_SLUG || "") || login === pr.author) {
      throw new Error("Missing or ineligible publishing identity.");
    }
    const target = pullRequestParams(context);
    const marker = `<!-- agent-hub-run:${context.runId}:${pr.head}:${context.runAttempt || env.GITHUB_RUN_ATTEMPT} -->`;
    const body = [review.summary, details?.join("\n"), marker].filter(Boolean).join("\n\n");
    const comments = review.findings.map(({ path, line, body }) => ({ path, line, body, side: "RIGHT" }));
    await revisions(client);
    const { data } = await github.rest.pulls.createReview({ ...target, commit_id: pr.head,
      event: review.verdict, body, comments });
    if (data.commit_id !== pr.head || data.user?.login !== login || data.state !== reviewStates[review.verdict]) {
      throw new Error("GitHub did not confirm the expected review.");
    }
  }
  if (review.verdict === "REQUEST_CHANGES") core.setFailed(name + " requested changes.");
}

module.exports = report;
