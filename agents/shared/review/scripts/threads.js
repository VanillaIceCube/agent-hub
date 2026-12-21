"use strict";

const crypto = require("node:crypto");
const { changeBlocks } = require("./diff");
const { identity } = require("./discussion");
const { protectedLabel } = require("../../core/scripts/judeverse");
const { pullRequestParams } = require("../../core/scripts/github");
const { independentChecksPassed } = require("./checks");

const THREADS = `query($owner:String!,$repo:String!,$number:Int!,$cursor:String) {
  repository(owner:$owner,name:$repo) { pullRequest(number:$number) {
    headRefOid reviewThreads(first:25,after:$cursor) { pageInfo { hasNextPage endCursor }
      nodes { id isResolved isOutdated viewerCanResolve comments(first:1) {
        nodes { id databaseId diffHunk path originalLine
          originalCommit { oid } author { login ... on Bot { databaseId } }
        }
      } }
    }
  } }
}`;

function citedAddedLine(root) {
  if (!Number.isSafeInteger(root.originalLine) || root.originalLine < 1) return null;
  for (const { added } of changeBlocks(root.diffHunk)) {
    const cited = added.find(entry => entry.line === root.originalLine);
    if (cited) return cited.text;
  }
  return null;
}

function replacementLine(patch, citedLine, original, replacement) {
  for (const { removed, added } of changeBlocks(patch)) {
    if (removed.length !== 1 || added.length !== 1) continue;
    if (removed[0].line === citedLine && removed[0].text === original && added[0].text === replacement) {
      return added[0].line;
    }
  }
  return null;
}

const CONVERSATION = `query($id:ID!) {
  node(id:$id) { ... on PullRequestReviewThread {
    id isResolved isOutdated viewerCanResolve
    comments(first:20) {
      pageInfo { hasNextPage }
      nodes { databaseId body author { login ... on Bot { databaseId } } }
    }
  } }
}`;

async function verifiedReplacement(readGithub, repo, head, root, evidence) {
  const removed = String(evidence.removed_code || "");
  const replacement = String(evidence.replacement_code || "");
  const original = root.originalCommit?.oid;
  if (!original || !root.path || root.path.includes("..")) return null;
  if (removed.trim().length < 8 || replacement.trim().length < 8 || removed.length > 2000 || replacement.length > 2000)
    return null;
  if (removed === replacement || citedAddedLine(root) !== removed) return null;
  if (typeof evidence.reason !== "string" || evidence.reason.trim().length < 20) return null;

  // Verify the specific replacement in the patch and at HEAD. A match elsewhere cannot resolve a finding.
  const { data: comparison } = await readGithub.rest.repos.compareCommitsWithBasehead({
    ...repo,
    basehead: `${original}...${head}`,
  });
  if (
    comparison.merge_base_commit?.sha !== original ||
    !Array.isArray(comparison.files) ||
    comparison.files.length >= 300
  )
    return null;
  const change = comparison.files.find(
    file => file.filename === root.path && file.status === "modified" && !file.previous_filename,
  );
  const line = replacementLine(change?.patch, root.originalLine, removed, replacement);
  if (!line) return null;
  const { data: file } = await readGithub.rest.repos.getContent({ ...repo, path: root.path, ref: head });
  if (Array.isArray(file) || file.encoding !== "base64" || file.size > 200000 || !file.content) return null;
  const source = Buffer.from(file.content, "base64").toString("utf8");
  if (source.includes(removed) || source.split(/\r?\n/)[line - 1] !== replacement) return null;
  return crypto
    .createHash("sha256")
    .update(JSON.stringify([root.databaseId, removed, replacement]))
    .digest("hex");
}

async function resolveThread(github, thread, current, ownConversation) {
  const variables = { id: thread.id };
  const { node } = await github.graphql(CONVERSATION, variables);
  if (!ownConversation(node) || node.isResolved || !node.isOutdated || !node.viewerCanResolve) return false;
  await current();
  const result = await github.graphql(
    `mutation($id:ID!) { resolveReviewThread(input:{threadId:$id}) { thread { id isResolved } } }`,
    variables,
  );
  const resolved = result.resolveReviewThread?.thread;
  if (resolved?.id !== thread.id || resolved.isResolved !== true) throw new Error("resolution_unconfirmed");
  try {
    const verified = await github.graphql(CONVERSATION, variables);
    if (!ownConversation(verified.node) || verified.node.isResolved !== true) throw new Error("resolution_unconfirmed");
    await current();
    return true;
  } catch (error) {
    // Undo only our confirmed mutation if the head or conversation changed during resolution.
    const undone = await github.graphql(
      `mutation($id:ID!) { unresolveReviewThread(input:{threadId:$id}) { thread { id isResolved } } }`,
      variables,
    );
    if (undone.unresolveReviewThread?.thread?.isResolved !== false) throw new Error("resolution_recovery_unconfirmed");
    throw error;
  }
}

async function reconcileOnce({ github, context, core, parsed, appSlug, readGithub, personaName, reviewChecks }) {
  const decisions = parsed.reconciliations;
  if (!Array.isArray(decisions) || decisions.length === 0) return;
  const report = { requested: decisions.length, followed_up: 0, resolved: 0, skipped: 0, unavailable: false };
  const pull = context.payload.pull_request;
  const expected = pull.head?.sha;
  const args = pullRequestParams(context);
  try {
    if (!readGithub) throw new Error("read_only_evidence_client_unavailable");
    const bot = await identity(github, appSlug);
    const graphqlLogin = bot.login.replace(/\[bot\]$/, "");
    const own = comment => comment?.author?.databaseId === bot.id && comment.author.login === graphqlLogin;
    const current = async () => {
      const { data } = await github.rest.pulls.get(args);
      const sameRepo = data.head.repo?.full_name === `${context.repo.owner}/${context.repo.repo}`;
      if (data.head.sha !== expected || data.base.sha !== pull.base.sha || data.state !== "open" ||
          !sameRepo || data.labels?.some(protectedLabel)) {
        throw new Error("stale_or_ineligible_head");
      }
    };
    await current();
    let cursor;
    const threads = [];
    for (let page = 0; page < 5; page++) {
      const result = await github.graphql(THREADS, { ...context.repo, number: pull.number, cursor });
      const pr = result.repository.pullRequest;
      if (pr.headRefOid !== expected) throw new Error("stale_head");
      threads.push(...pr.reviewThreads.nodes);
      if (!pr.reviewThreads.pageInfo.hasNextPage) break;
      cursor = pr.reviewThreads.pageInfo.endCursor;
    }
    const seen = new Set();
    for (const decision of decisions.slice(0, 5)) {
      const id = decision?.comment_id;
      if (!Number.isSafeInteger(id) || seen.has(id)) {
        report.skipped++;
        continue;
      }
      seen.add(id);
      const thread = threads.find(t => t.comments.nodes[0]?.databaseId === id);
      const root = thread?.comments.nodes[0];
      const { action, evidence } = decision;
      if (
        !own(root) ||
        thread.isResolved ||
        !evidence ||
        evidence.head_sha !== expected ||
        !["follow_up", "resolve"].includes(action)
      ) {
        report.skipped++;
        continue;
      }

      const complete = node =>
        node?.id === thread.id && !node.comments.pageInfo.hasNextPage && node.comments.nodes[0]?.databaseId === id;
      const ownConversation = node => complete(node) && node.comments.nodes.every(own);
      const { node } = await github.graphql(CONVERSATION, { id: thread.id });
      if (!complete(node) || node.isResolved || (action === "resolve" && !ownConversation(node))) {
        report.skipped++;
        continue;
      }
      const fingerprint = await verifiedReplacement(readGithub, context.repo, expected, root, evidence);
      if (!fingerprint) {
        report.skipped++;
        continue;
      }
      const marker = `<!-- ai-follow-up:${bot.id}:${fingerprint} -->`;
      if (node.comments.nodes.some(comment => own(comment) && comment.body?.includes(marker))) {
        report.skipped++;
        continue;
      }
      await current();
      if (action === "resolve") {
        const clean = parsed.event === "APPROVE" && !parsed.findings?.length && !parsed.comments?.length;
        if (!clean || !thread.isOutdated || !thread.viewerCanResolve) {
          report.skipped++;
          continue;
        }
        const passed = await independentChecksPassed({
          readGithub,
          github,
          repo: context.repo,
          pull: args,
          head: expected,
          personaName,
          reviewChecks,
        });
        if (!passed || !(await resolveThread(github, thread, current, ownConversation))) {
          report.skipped++;
          continue;
        }
        report.resolved++;
      }
      // Never quote model output or source code in follow-ups.
      const message =
        action === "resolve"
          ? "The outdated finding was revalidated by this persona's clean review and its own thread resolution was verified."
          : "The source evidence changed; the finding remains open for review.";
      await current();
      await github.rest.pulls.createReplyForReviewComment({
        ...args,
        comment_id: id,
        body: `${marker}\nCurrent revision \`${expected}\` replaces the cited source line. ${message}`,
      });
      report.followed_up++;
    }
  } catch (error) {
    report.unavailable = true;
    report.http_status = Number.isInteger(error.status) ? error.status : null;
    core.warning(
      "Reviewer follow-up incomplete or unavailable; no unverified resolution is claimed. Existing review and security gates remain authoritative.",
    );
  }
  core.info(`Reviewer reconciliation: ${JSON.stringify(report)}`);
  return report;
}
// Same-process callers serialize too. Across Actions runs the existing persona/
// PR concurrency group uses cancel-in-progress:false; never use this helper in
// an uncoordinated writer workflow. Pending events may be coalesced by GitHub.
const pending = new Map();
async function reconcile(args) {
  const key = JSON.stringify([args.context.repo, args.context.payload.pull_request.number, args.appSlug]);
  const previous = pending.get(key) || Promise.resolve();
  const task = previous.catch(() => {}).then(() => reconcileOnce(args));
  pending.set(key, task);
  try {
    return await task;
  } finally {
    if (pending.get(key) === task) pending.delete(key);
  }
}
module.exports = { reconcile };
