"use strict";

const { reviewerFor, revisions } = require("../../scripts/review-context");
const { listPullFiles, pullRequestParams } = require("../../../agents/shared/core/scripts/github");
const { addedLines } = require("../../../agents/shared/review/scripts/parse-diff");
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
    eligible: env.ELIGIBLE === "true" && !env.BLOCKERS, major: env.MAJOR === "true", assess,
  });
  const pr = await revisions(client);
  if (review.findings.length) {
    const files = await listPullFiles(github, context);
    const added = new Map(files.map(file => [file.filename, addedLines(file.patch)]));
    for (const finding of review.findings) {
      if (!added.get(finding.path)?.has(finding.line)) throw new Error("Finding is outside the verified PR additions.");
    }
  }

  if (review.findings.length && env.PUBLISH !== "true") await revisions(client);
  const live = env.PUBLISH === "true";
  let delivery = live ? "Publication withheld" : "Preview only";
  let deliveryError;
  if (!failure && live) {
    try {
      await publish(client, env, pr, review, details);
      delivery = "Published";
    } catch (error) {
      deliveryError = error;
      delivery = "Publication unconfirmed";
    }
  }
  const reason = deliveryError ? "Could not verify delivery of the review." :
    failure || (review.verdict === "REQUEST_CHANGES" ? name + " requested changes." : "");
  const outcome = reason ? "BLOCKED" : "PASSED";
  const summary = [
    pr.name + "#" + pr.number + " · " + pr.base + " → " + pr.head,
    "**Check outcome** " + outcome + " · **Proposed verdict** " + review.verdict + " · " + delivery,
  ];
  if (reason) summary.push("**Reason** " + reason);
  if (env.BLOCKERS) summary.push("**Upstream checks** " + env.BLOCKERS);
  summary.push(JSON.stringify(review, null, 2).replace(/^/gm, "    "));
  await core.summary.addHeading(name + " review").addRaw("\n" + summary.join("\n\n") + "\n").write();
  if (deliveryError) throw deliveryError;
  if (reason) core.setFailed(reason);
}

async function publish(client, env, pr, review, details) {
  const { github, context } = client;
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

module.exports = report;
