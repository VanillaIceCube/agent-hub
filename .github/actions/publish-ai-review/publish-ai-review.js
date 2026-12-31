"use strict";

const { reviewerFor, revisions } = require("../../scripts/review-context");
const { listPullFiles, pullRequestParams } = require("../../../agents/shared/core/scripts/github");
const { addedLines } = require("../../../agents/shared/review/scripts/parse-diff");
const { parseReview, validateVerdict } = require("../../../agents/shared/review/scripts/validate-verdict");
const { formatReview } = require("./format-review");

const reviewStates = {
  APPROVE: "APPROVED",
  COMMENT: "COMMENTED",
  REQUEST_CHANGES: "CHANGES_REQUESTED",
};

async function report(client, env) {
  const { github, context, core } = client;
  const reviewer = reviewerFor(env.REVIEWER);
  const pr = await revisions(client);
  let files;
  const pullFiles = () => files ??= listPullFiles(github, context);
  let raw = env.REVIEW;
  if (reviewer.applyPolicy) {
    const proposal = parseReview(raw, reviewer);
    await reviewer.applyPolicy(proposal, { github, context, pr, pullFiles });
    raw = JSON.stringify(proposal);
  }
  // Apply the same verdict, scorecard and upstream checks to the result we actually publish.
  const { review, details, failure } = validateVerdict(raw, {
    eligible: env.ELIGIBLE === "true" && !env.BLOCKERS, major: env.MAJOR === "true", reviewer,
  });
  // A model can explain an observed result, but cannot change it.
  if (!failure && reviewer.gateChecks) {
    const checks = JSON.parse(env.GATE_CHECKS || "[]");
    if (!checks.length) throw new Error("Missing trusted gate results.");
    for (const [index, gate] of checks.entries()) {
      if (review.checks[index].status === gate.status) continue;
      if (review.findings.some(item => item.blocking && item.check === index + 1)) {
        throw new Error("Blocking finding contradicts the verified gate result.");
      }
      review.checks[index] = gate;
    }
  }
  const inlineFindings = review.findings.filter(item => item.path !== null);
  if (inlineFindings.length) {
    const added = new Map((await pullFiles()).map(file => [file.filename, addedLines(file.patch)]));
    for (const finding of inlineFindings) {
      if (!added.get(finding.path)?.has(finding.line)) throw new Error("Finding is outside the verified PR additions.");
    }
  }

  let delivery = "Publication withheld";
  let deliveryError;
  const progress = { receipts: [] };
  if (!failure) {
    try {
      await publish(client, env, pr, reviewer, review, details, progress);
      delivery = "Published";
    } catch (error) {
      deliveryError = error;
      delivery = "Publication unconfirmed";
    }
  }
  const reason = deliveryError ? "Could not verify delivery of the review." :
    failure || progress.failure || (review.verdict === "REQUEST_CHANGES" ? reviewer.name + " requested changes." : "");
  const outcome = reason ? "BLOCKED" : "PASSED";
  const summary = [
    pr.name + "#" + pr.number + " · " + pr.base + " → " + pr.head,
    "**Check outcome** " + outcome + " · **Proposed verdict** " + review.verdict + " · " + delivery,
  ];
  if (reason) summary.push("**Reason** " + reason);
  for (const receipt of progress.receipts) if (receipt) summary.push(receipt);
  if (deliveryError && progress.failure) summary.push(progress.failure);
  if (env.BLOCKERS) summary.push("**Upstream checks** " + env.BLOCKERS);
  summary.push(JSON.stringify(review, null, 2).replace(/^/gm, "    "));
  await core.summary.addHeading(reviewer.name + " review").addRaw("\n" + summary.join("\n\n") + "\n").write();
  if (deliveryError) throw deliveryError;
  if (reason) core.setFailed(reason);
}

async function publish(client, env, pr, reviewer, review, details, progress) {
  const { github, context } = client;
  const login = env.APP_SLUG + "[bot]";
  if (!/^[a-z0-9][a-z0-9-]*$/.test(env.APP_SLUG || "") || login === pr.author) {
    throw new Error("Missing or ineligible publishing identity.");
  }
  const target = pullRequestParams(context);
  const marker = `<!-- agent-hub-run:${context.runId}:${pr.head}:${context.runAttempt || env.GITHUB_RUN_ATTEMPT} -->`;
  if (reviewer.updateRecords) {
    try {
      await reviewer.updateRecords({
        github, context, login, hash: env.RECORD_HASH, plan: review.bookkeeping,
        syncReviewLane(issue, verify) {
          const project = require(process.env.GITHUB_WORKSPACE + "/policy/.github/scripts/judeverse-project");
          return project.syncReviewLane(issue, verify);
        },
      }, progress);
    } catch (error) {
      // Preserve verified work and the assessment, without publishing untrusted API errors.
      const status = Number.isInteger(error.status) ? " (HTTP " + error.status + ")" : "";
      progress.failure = "Bookkeeping stopped while " + progress.step + status + ". Check the records before retrying.";
    }
  }
  const event = progress.failure && review.verdict === "APPROVE" ? "COMMENT" : review.verdict;
  const { summary, comments } = formatReview(reviewer, { ...review, verdict: event }, details, progress.receipts, progress.failure);
  const body = summary + "\n\n" + marker;
  await revisions(client);
  const { data } = await github.rest.pulls.createReview({ ...target, commit_id: pr.head,
    event, body, comments });
  if (data.commit_id !== pr.head || data.user?.login !== login || data.state !== reviewStates[event]) {
    throw new Error("GitHub did not confirm the expected review.");
  }
}

module.exports = report;
