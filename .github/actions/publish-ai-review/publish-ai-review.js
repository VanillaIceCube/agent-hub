"use strict";

const { reviewerFor, revisions } = require("../../scripts/review-context");
const { listPullFiles, pullRequestParams } = require("../../../agents/shared/core/scripts/github");
const { changeBlocks } = require("../../../agents/shared/review/scripts/diff");
const schema = require("../../../agents/shared/review/prompts/review.schema.json");

function validate(raw) {
  if (!raw || Buffer.byteLength(raw) > 48000) throw new Error("Missing or oversized review.");
  const review = JSON.parse(raw);
  const text = value => typeof value === "string" && value.trim().length > 0;
  if (!schema.properties.verdict.enum.includes(review?.verdict) || !text(review.summary) ||
      !Array.isArray(review.findings) || !schema.required.every(key => Object.hasOwn(review, key)) || Object.keys(review).length !== schema.required.length) {
    throw new Error("Invalid review result.");
  }
  for (const finding of review.findings) {
    if (!text(finding?.path) || !Number.isSafeInteger(finding.line) || finding.line < 1 ||
        !text(finding.body) || Object.keys(finding).length !== schema.properties.findings.items.required.length) {
      throw new Error("Invalid review finding.");
    }
  }
  if ((review.verdict === "APPROVE" && review.findings.length) ||
      (review.verdict === "REQUEST_CHANGES" && !review.findings.length)) {
    throw new Error("Review findings contradict the verdict.");
  }
  if (review.major_upgrade_brief !== null) {
    const brief = review.major_upgrade_brief;
    const keys = schema.properties.major_upgrade_brief.anyOf[0].required;
    if (!brief || Object.keys(brief).length !== keys.length ||
        !keys.every(key => key === "sources" ? Array.isArray(brief.sources) && brief.sources.every(text) : text(brief[key]))) {
      throw new Error("Invalid major upgrade brief.");
    }
  }
  return review;
}

async function report(client, env) {
  const { github, context, core } = client;
  const { name, assess } = reviewerFor(env.REVIEWER);
  const review = validate(env.REVIEW);
  const pr = await revisions(client);
  const major = env.MAJOR === "true";
  if ((major || review.major_upgrade_brief) && !assess) throw new Error("Unexpected upgrade brief.");
  const brief = assess?.(review, { requireMajorUpgradeBrief: major }) || {};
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
  if (review.verdict === "INCOMPLETE") return core.setFailed("Essential review evidence was unavailable.");
  if (brief.unavailable) return core.setFailed(brief.unavailable);
  if (review.verdict === "APPROVE" && env.ELIGIBLE !== "true") {
    return core.setFailed("The upstream checks do not permit approval.");
  }

  if (env.PUBLISH === "true") {
    const login = env.APP_SLUG + "[bot]";
    if (!/^[a-z0-9][a-z0-9-]*$/.test(env.APP_SLUG || "") || login === pr.author) {
      throw new Error("Missing or ineligible publishing identity.");
    }
    const target = pullRequestParams(context);
    const marker = `<!-- agent-hub-run:${context.runId}:${pr.head}:${context.runAttempt || env.GITHUB_RUN_ATTEMPT} -->`;
    const body = [review.summary, brief.details?.join("\n"), marker].filter(Boolean).join("\n\n");
    const comments = review.findings.map(({ path, line, body }) => ({ path, line, body, side: "RIGHT" }));
    await revisions(client);
    const { data } = await github.rest.pulls.createReview({ ...target, commit_id: pr.head,
      event: review.verdict, body, comments });
    const state = review.verdict === "APPROVE" ? "APPROVED" : "CHANGES_REQUESTED";
    if (data.commit_id !== pr.head || data.user?.login !== login || data.state !== state) {
      throw new Error("GitHub did not confirm the expected review.");
    }
  }
  if (review.verdict === "REQUEST_CHANGES") core.setFailed(name + " requested changes.");
}

module.exports = report;
