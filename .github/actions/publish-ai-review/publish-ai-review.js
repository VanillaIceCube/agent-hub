"use strict";

const { verifyPull } = require("../../scripts/review-session");
const { limits } = require("../../../agents/shared/core/scripts/policy");
const { listPullFiles, pullRequestParams } = require("../../../agents/shared/core/scripts/github");
const { reviewBotLogin } = require("../../../agents/shared/review/scripts/discussion");
const { reconcile } = require("../../../agents/shared/review/scripts/threads");
const { probeReadEvidence } = require("../../../agents/shared/review/scripts/checks");
const { reviewerFor, reviewChecks, taskFor } = require("../../scripts/reviewers");
const {
  parseReview, prepareReview,
  reviewDeliveryPattern, reviewStateForEvent,
} = require("../../../agents/shared/review/scripts/verdict");

async function deliver({ github, context, core }, env) {
  const { role, target, reviewer, major, codeql, mode, started } = JSON.parse(env.SESSION);
  if (!env.EVIDENCE_TOKEN) throw new Error("Missing independent evidence token");
  const deadline = started + limits.reviewMs;
  context.payload.pull_request = await verifyPull(github, context, target, deadline);
  const readGithub = new github.constructor({ auth: env.EVIDENCE_TOKEN, baseUrl: env.GITHUB_API_URL });
  await publishAiReview({
    github, readGithub, context, core, deadline, raw: env.REVIEW_BODY,
    publish: env.PUBLISH === "true" && mode !== "preview",
    personaName: taskFor(role).reviewer.name, appSlug: reviewer.login.replace(/\[bot\]$/, ""),
    codeqlApprovalEligible: codeql === true, requireMajorUpgradeBrief: major === true,
  });
}

async function publishAiReview({
  github,
  context,
  core,
  raw,
  personaName,
  codeqlApprovalEligible,
  requireMajorUpgradeBrief = false,
  appSlug,
  readGithub,
  deadline,
  publish = false,
  runAttempt = Number(process.env.GITHUB_RUN_ATTEMPT ?? 1),
}) {
  const reviewer = reviewerFor(personaName);
  if (readGithub) await probeReadEvidence({ readGithub, context, core });
  const review = parseReview(raw, reviewer, { codeqlApprovalEligible, requireMajorUpgradeBrief });
  if (review.unavailable || review.blocked) {
    core.setFailed(review.unavailable || review.blocked);
    return;
  }
  const { parsed } = review;
  const { event } = parsed;
  const { owner, repo, pull_number } = pullRequestParams(context);
  const files = await listPullFiles(github, context);

  const botLogin = reviewBotLogin(appSlug);
  if (event === "APPROVE" && context.payload.pull_request.user?.login === botLogin) {
    core.setFailed(`${personaName} cannot approve its own pull request.`);
    return;
  }

  const isOwnReviewItem = item => item.user?.login === botLogin;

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
  if (!(Date.now() < deadline)) throw new Error("Review deadline passed");
  if (currentPull.state !== "open" || currentPull.head.sha !== context.payload.pull_request.head.sha ||
      currentPull.base.sha !== context.payload.pull_request.base.sha) {
    core.setFailed("PR closed or the base or head changed. Rerun on the current revision.");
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
    // A fresh workflow run can follow a lost acknowledgement. Do not repeat an
    // identical verdict or a clean approval just because the wording changed.
    const latest = ownPriorReviews.filter(item => item.commit_id === head &&
      reviewDeliveryPattern.test(item.body || "")).at(-1);
    if (!previous && latest?.state === reviewStateForEvent(event) && !comments.length &&
        (latest.body.replace(reviewDeliveryPattern, "").trim() === body.trim() ||
          (event === "APPROVE" && !review.details))) previous = latest;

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

module.exports = { deliver, publishAiReview };
