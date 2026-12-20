"use strict";

const { setTimeout: wait } = require("node:timers/promises");
const { taskFor } = require("./reviewers");
const { sentence } = require("./submit-review");
const { clip } = require("../../agents/shared/review/scripts/discussion");

async function humanQuestion(github, repo, pull, key, role) {
  const match = /^(comment|inline)-([1-9]\d*)$/.exec(key);
  if (!match) throw new Error("Expected a PR question ID");
  const inline = match[1] === "inline";
  const get = inline ? github.rest.pulls.getReviewComment : github.rest.issues.getComment;
  const { data } = await get({ ...repo, comment_id: Number(match[2]) });
  const prefix = "/" + role + " ";
  if (data.id !== Number(match[2]) || data.user?.type !== "User" || !["OWNER", "MEMBER", "COLLABORATOR"].includes(data.author_association) ||
      data.created_at !== data.updated_at || !data.body?.startsWith(prefix) || !data.body.endsWith("?") ||
      !sentence(data.body) || data.body.includes("\n") ||
      (inline ? data.pull_request_url !== pull.url || data.commit_id !== pull.head.sha || !data.line :
        data.issue_url !== pull.issue_url)) throw new Error("Unauthorized or stale question");
  const permission = await github.rest.repos.getCollaboratorPermissionLevel({ ...repo, username: data.user.login });
  if (!["write", "admin", "maintain"].includes(permission.data.permission)) throw new Error("Insufficient permission");
  return { key, root: inline ? data.in_reply_to_id || data.id : null,
    text: clip(data.body, 2000), author: data.user.id, url: data.html_url };
}

async function reply({ github, repo, pull, role, current }, expected, draft) {
  const question = await humanQuestion(github, repo, await current(), expected.key, role);
  if (JSON.stringify(question) !== JSON.stringify(expected)) throw new Error("Question changed");
  const body = draft.summary + "\n\n" + draft.evidence.join("\n") + "\n\n<!-- reply " + question.key + " " + pull.head.sha + " -->";
  if (question.root) {
    await github.rest.pulls.createReplyForReviewComment({ ...repo, pull_number: pull.number, comment_id: question.root, body });
  } else {
    await github.rest.issues.createComment({ ...repo, issue_number: pull.number, body: "[Question](" + question.url + ")\n\n" + body });
  }
}

async function readMessage(channel, slot) {
  const { github, repo, pull, digest } = channel;
  const { data } = await github.rest.issues.getComment({ ...repo, comment_id: slot.comment });
  if (data.id !== slot.comment || data.user?.type !== "Bot" ||
      data.performed_via_github_app?.id !== taskFor(slot.role).app ||
      data.issue_url !== pull.issue_url || data.created_at !== data.updated_at ||
      digest(data.body) !== slot.digest || !data.body.includes(pull.head.sha)) throw new Error("Untrusted handoff");
  return data;
}

async function post(channel, kind, key, body, to) {
  const { github, repo, pull, meter, current, digest } = channel;
  await meter("claim", { kind, key, to });
  await current();
  const { data } = await github.rest.issues.createComment({ ...repo, issue_number: pull.number, body });
  if (data.body !== body || data.performed_via_github_app?.id !== taskFor(channel.role).app) {
    throw new Error("Handoff identity mismatch");
  }
  await meter("record", { kind, key, comment: data.id, digest: digest(body) });
}

async function answer(channel, draft, { evidence, plan: answers }, slots) {
  const { questions, keys } = evidence;
  const incoming = keys.map(key => slots.find(s => s.kind === "ask" && s.key === key && s.target === channel.role));
  if (incoming.some(s => !s) || incoming.length !== answers.length) throw new Error("Unexpected consultation");
  for (const [i, slot] of incoming.entries()) {
    const { decision, text } = answers[i];
    const original = await readMessage(channel, slot);
    if (original.body !== questions[i]) throw new Error("Question changed");
    const body = decision + " · [Question](" + original.html_url + ") · " + channel.pull.head.sha + "\n\n" + text;
    await post(channel, "answer", slot.key, body);
    if (decision === "concern" && !draft.findings.length) {
      draft.missing.push("Specialist concern — " + text);
    }
  }
}

function questionKey(digest, q) {
  return digest(JSON.stringify([q.path, q.line, q.text.trim().toLowerCase()]));
}

async function handoff(channel, draft, sleep = wait, now = Date.now) {
  const { role, pull, meter, current, digest } = channel;
  const end = Math.min(channel.deadline - 15000, now() + 45000);
  const q = draft.question;
  if (q && !draft.missing.length) {
    const key = questionKey(digest, q);
    const body = q.kind + " → " + taskFor(q.to).reviewer.name + " · " + pull.head.sha +
      "\n\n" + q.path + " L" + q.line + " — " + q.text;
    await post(channel, "ask", key, body, q.to);
  }
  let state;
  // A fast specialist must stay available until slower reviewers have posted their questions.
  do {
    await current();
    state = await meter("ready");
    if (state.ready >= 3 || now() >= end) break;
    await sleep(Math.min(4000, end - now()));
  } while (true);
  const incoming = state.slots.filter(s => s.kind === "ask" && s.target === role &&
    !state.slots.some(other => other.kind === "answer" && other.key === s.key));
  if (!incoming.length || now() >= channel.deadline - 15000 || draft.missing.length) return;
  const questions = [];
  for (const slot of incoming) questions.push((await readMessage(channel, slot)).body);
  const grant = await meter("consultation");
  if (!grant.granted) return;
  return { keys: incoming.map(slot => slot.key), questions, evidence: draft.evidence, findings: draft.findings };
}

async function respond(channel, draft, answers, sleep = wait, now = Date.now) {
  const { role, meter, current, digest } = channel;
  const q = draft.question;
  const key = q && !draft.missing.length ? questionKey(digest, q) : null;
  let state = await meter("ready");
  if (answers) await answer(channel, draft, answers, state.slots);
  if (!key) return;
  const end = Math.min(channel.deadline - 15000, now() + 75000);

  let result;
  do {
    await current();
    state = await meter("ready");
    result = state.slots.find(s => s.kind === "answer" && s.key === key && s.role === q?.to);
    if (result || now() >= end) break;
    await sleep(Math.min(4000, end - now()));
  } while (true);
  if (result) {
    const original = state.slots.find(s => s.kind === "ask" && s.key === key && s.role === role && s.target === q.to);
    await readMessage(channel, original);
    const message = await readMessage(channel, result);
    draft.evidence.push("Specialist response " + message.html_url);
    if (message.body.startsWith("clear ·")) return;
    if (message.body.startsWith("concern ·") && q.kind === "defer") {
      draft.findings = draft.findings.filter(f => f.path !== q.path || f.line !== q.line);
      if (!draft.findings.length) draft.event = "COMMENT";
      return;
    }
  }
  if (q?.material || (result && draft.event === "APPROVE")) draft.missing.push("Needs human review — " + q.text);
}

module.exports = { handoff, respond, humanQuestion, reply, readMessage };
