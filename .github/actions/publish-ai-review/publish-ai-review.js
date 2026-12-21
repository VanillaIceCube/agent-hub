"use strict";

const { listPullFiles, pullRequestParams } = require("../../../agents/shared/core/scripts/github");
const { reviewBotLogin } = require("../../../agents/shared/review/scripts/discussion");
const { reconcile } = require("../../../agents/shared/review/scripts/threads");
const { probeReadEvidence } = require("../../../agents/shared/review/scripts/checks");
const { reviewerFor, reviewChecks } = require("../../scripts/reviewers");
const {
  parseReview, prepareReview, incompleteReview, unavailableReviewMarker, unavailableReviewBody,
  reviewDeliveryPattern, reviewStateForEvent,
} = require("../../../agents/shared/review/scripts/verdict");

async function publishUnavailableReview({
  github,
  context,
  core,
  reviewer,
  reason,
  publish,
}) {
  if (!publish) {
    core.setFailed(reason);
    return;
  }
  const { owner, repo, pull_number } = pullRequestParams(context);
  const pull = context.payload.pull_request;
  const personaName = reviewer.name;
  const marker = unavailableReviewMarker(
    personaName,
    pull.head?.sha || context.sha || "unknown",
    repo,
  );

  try {
    const priorReviews = await github.paginate(github.rest.pulls.listReviews, {
      owner,
      repo,
      pull_number,
      per_page: 100,
    });
    if (!priorReviews.some((review) => review.body?.includes(marker))) {
      await github.rest.pulls.createReview({
        owner,
        repo,
        pull_number,
        commit_id: pull.head?.sha,
        event: "COMMENT",
        body: unavailableReviewBody(reviewer, marker),
      });
    } else {
      core.warning(
        `${personaName} already posted an unavailable notice for this commit.`,
      );
    }
  } catch (error) {
    core.warning(
      `${personaName} could not publish its unavailable notice: ${error.message}`,
    );
  }

  core.setFailed(reason);
}

async function publishAiReview({
  github,
  context,
  core,
  raw,
  personaName,
  diffBytes,
  maxBytes,
  codeqlApprovalEligible,
  requireMajorUpgradeBrief = false,
  appSlug,
  readGithub,
  publish = false,
  runAttempt = Number(process.env.GITHUB_RUN_ATTEMPT ?? 1),
}) {
  const reviewer = reviewerFor(personaName);
  if (readGithub) await probeReadEvidence({ readGithub, context, core });
  const review = diffBytes || maxBytes
    ? incompleteReview(reviewer, diffBytes, maxBytes)
    : parseReview(raw, reviewer, { codeqlApprovalEligible, requireMajorUpgradeBrief });
  if (review.unavailable) {
    return publishUnavailableReview({ github, context, core, reviewer, publish, reason: review.unavailable });
  }
  if (review.blocked) {
    core.setFailed(review.blocked);
    return;
  }
  const { parsed } = review;
  const { event } = parsed;
  const { owner, repo, pull_number } = pullRequestParams(context);
  const files = await listPullFiles(github, context);

  let botLogin;
  try {
    botLogin = await reviewBotLogin(github, appSlug);
  } catch (error) {
    core.warning(
      `Could not resolve authenticated GitHub App slug: ${error.message}`,
    );
  }

  if (event === "APPROVE" && botLogin && context.payload.pull_request.user?.login === botLogin) {
    core.setFailed(`${personaName} cannot approve its own pull request.`);
    return;
  }

  const isOwnReviewItem = (item) => Boolean(botLogin) && item.user?.login === botLogin;

  const reviewParams = { owner, repo, pull_number, per_page: 100 };
  const priorReviews = await github.paginate(github.rest.pulls.listReviews, reviewParams);
  const priorComments = await github.paginate(github.rest.pulls.listReviewComments, reviewParams);
  const ownPriorReviews = priorReviews.filter(isOwnReviewItem);
  const { body, comments, suppressed, unplaced, malformed } = prepareReview(review, {
    files, ownPriorReviews, priorComments: priorComments.filter(isOwnReviewItem),
  });
  if (suppressed) core.info?.(`${suppressed} duplicate ${personaName} inline comment(s) were suppressed.`);
  if (unplaced) core.info?.(`${unplaced} ${personaName} finding(s) were moved into the review body.`);
  if (malformed) core.warning(`${malformed} malformed ${personaName} inline comment(s) were omitted.`);

  const { data: currentPull } = await github.rest.pulls.get({ owner, repo, pull_number });
  if (currentPull.head.sha !== context.payload.pull_request.head.sha) {
    core.setFailed("PR head changed; rerun review on the current revision.");
    return;
  }
  if (publish) {
    if (!Number.isSafeInteger(runAttempt) || runAttempt < 1) {
      core.setFailed("Invalid GitHub Actions run attempt.");
      return;
    }
    const head = currentPull.head.sha;
    const runId = String(context.runId);
    let previous;
    for (const review of ownPriorReviews) {
      if (review.commit_id !== head) continue;
      const marker = review.body?.match(reviewDeliveryPattern);
      if (!marker || marker[1] !== runId || marker[2] !== head) continue;

      // Reviews published before attempt tracking use the original delivery key.
      const publishedAttempt = Number(marker[3] ?? 1);
      if (publishedAttempt > runAttempt) {
        core.setFailed("A newer attempt already published a verdict for this head.");
        return;
      }
      if (publishedAttempt === runAttempt) previous ??= review;
    }
    // Reconciliation can be retried after the native review write succeeds.
    if (!previous) {
      const delivery = `<!-- agent-hub-run:${runId}:${head}:${runAttempt} -->`;
      await github.rest.pulls.createReview({
        owner, repo, pull_number, commit_id: head, event,
        body: `${body}\n\n${delivery}`,
        comments: comments.length ? comments : undefined,
      });
    } else if (previous.state !== reviewStateForEvent(event)) {
      core.setFailed("This attempt already published a different verdict for this head.");
      return;
    }
    await reconcile({ github, context, core, parsed, appSlug, personaName, reviewChecks, readGithub });
  } else {
    const preview = JSON.stringify({ repository: `${owner}/${repo}`, head: currentPull.head.sha, personaName, event, body, comments }, null, 2);
    const escaped = preview.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    await core.summary.addHeading("Proposed pull request review", 3).addCodeBlock(escaped, "json").write();
    core.info(`Preview ${personaName} on ${currentPull.head.sha}: ${event}, ${comments.length} inline comment(s).`);
  }

  if (event === "REQUEST_CHANGES") {
    core.setFailed(`${personaName} requested changes.`);
  }
}

module.exports = { publishAiReview };
