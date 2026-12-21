"use strict";

const { limits, reviewers } = require("../../agents/shared/core/scripts/policy");
const { setTimeout: wait } = require("node:timers/promises");
const { taskFor } = require("./reviewers");
const { proposal, readProposal, applyDiscussion } = require("../../agents/shared/review/scripts/consultation");
const { clip, sentence } = require("../../agents/shared/core/scripts/text");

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

async function post(channel, kind, key, body, metadata = {}) {
  const { github, repo, pull, meter, current, digest } = channel;
  await meter("claim", { kind, key, ...metadata });
  await current();
  const { data } = await github.rest.issues.createComment({ ...repo, issue_number: pull.number, body });
  if (data.body !== body || data.performed_via_github_app?.id !== taskFor(channel.role).app) {
    throw new Error("Handoff identity mismatch");
  }
  await meter("record", { kind, key, comment: data.id, digest: digest(body) });
  return data;
}

function questionKey(digest, location, text) {
  return digest(JSON.stringify([location, text.trim().toLowerCase().replace(/\s+/g, " ")]));
}

async function ask(channel, q, offer, parent, source) {
  const { digest, pull, turn } = channel;
  const location = parent?.location || digest(JSON.stringify([q.path, q.line]));
  const key = questionKey(digest, location, q.text);
  const context = parent ? "[Follow-up](" + source.html_url + ")" : q.path + " L" + q.line;
  const body = q.kind + " → " + taskFor(q.to).reviewer.name + " · " + pull.head.sha + "\n\n" +
    (offer ? proposal(offer) + "\n\n" : "") + context + " — " + q.text;
  await post(channel, "ask", key, body, { turn, to: q.to, location, parent: parent?.key || null,
    transfer: q.kind === "defer", material: q.material });
}

async function answer(channel, { evidence, plan }, turn) {
  const { slots } = await channel.meter("discussion");
  const incoming = slots.filter(s => s.kind === "ask" && s.turn === turn && s.target === channel.role);
  if (turn !== evidence.turn || incoming.length !== plan.length || new Set(evidence.keys).size !== plan.length) {
    throw new Error("Unexpected consultation");
  }
  for (const [i, { decision, text, followup, accept }] of plan.entries()) {
    const slot = incoming.find(s => s.key === evidence.keys[i]);
    if (!slot) throw new Error("Unknown question");
    const original = await readMessage(channel, slot);
    if (original.body !== evidence.questions[i]) throw new Error("Question changed");
    const offer = readProposal(slot, original);
    if (accept && accept !== offer?.finding.id) throw new Error("Unmatched acceptance");
    const body = decision + " · [Question](" + original.html_url + ") · " + channel.pull.head.sha +
      (accept ? " · accepted " + accept : "") + "\n\n" + text;
    const published = await post(channel, "answer", slot.key, body);
    if (followup) await ask(channel, followup, followup.kind === "defer" ? offer : null, slot, published);
  }
}

async function handoff(channel, draft, sleep = wait, now = Date.now) {
  const { role, meter, current, turn, answers } = channel;
  if (answers) await answer(channel, answers, turn - 1);
  if (turn === 1 && !draft.missing.length) {
    for (const q of draft.questions || []) {
      const finding = q.kind === "defer" && draft.findings.find(item => item.id === q.findingId);
      if (q.kind === "defer" && !finding) throw new Error("Missing proposed finding");
      await ask(channel, q, finding ? { finding, event: draft.event } : null);
    }
  }
  // Each reviewer posts before marking this round ready, even when it has no questions.
  const end = Math.min(channel.deadline - limits.publishingReserveMs, now() + limits.readinessMs);
  let state;
  do {
    await current();
    state = await meter("ready", { turn });
    if (state.ready >= reviewers.length || now() >= end) break;
    await sleep(Math.min(4000, end - now()));
  } while (true);
  const asked = state.slots.filter(s => s.kind === "ask" && s.turn === turn);
  const active = turn < limits.rounds && asked.length > 0 && now() < channel.deadline - limits.publishingReserveMs;
  const incoming = asked.filter(s => s.target === role);
  if (!incoming.length || now() >= channel.deadline - limits.publishingReserveMs || draft.missing.length) return { active };
  const questions = [], history = [], offers = [];
  for (const slot of incoming) {
    const message = await readMessage(channel, slot);
    questions.push(message.body);
    offers.push(readProposal(slot, message));
    const thread = [];
    for (let key = slot.parent; key;) {
      const parent = state.slots.find(s => s.kind === "ask" && s.key === key);
      const response = state.slots.find(s => s.kind === "answer" && s.key === key);
      if (!parent || !response || parent.turn >= slot.turn || thread.length >= (limits.rounds - 1) * 2) throw new Error("Invalid thread");
      thread.unshift((await readMessage(channel, parent)).body, (await readMessage(channel, response)).body);
      key = parent.parent;
    }
    history.push(thread);
  }
  const grant = await meter("consultation");
  if (!grant.granted) return { active };
  return { active, task: { turn, keys: incoming.map(slot => slot.key), questions, history, offers,
    evidence: draft.evidence, findings: draft.findings } };
}

async function respond(channel, draft, answers, sleep = wait, now = Date.now) {
  const { role, meter, current, digest } = channel;
  if (answers) await answer(channel, answers, limits.rounds);
  const end = Math.min(channel.deadline - limits.publishingReserveMs, now() + limits.answersMs);
  let slots, questions, responses;
  // Rebuild the discussion from authenticated comments. No mutable draft passes between jobs.
  do {
    await current();
    ({ slots } = await meter("discussion"));
    questions = slots.filter(s => s.kind === "ask");
    responses = new Map(slots.filter(s => s.kind === "answer").map(s => [s.key, s]));
    if (questions.every(q => responses.has(q.key)) || now() >= end) break;
    await sleep(Math.min(4000, end - now()));
  } while (true);
  const initial = new Map((draft.questions || []).map(q =>
    [questionKey(digest, digest(JSON.stringify([q.path, q.line])), q.text), q]));
  const exchanges = [];
  for (const slot of questions) {
    const original = await readMessage(channel, slot);
    const result = responses.get(slot.key);
    const message = result && await readMessage(channel, result);
    if (result && result.role !== slot.target) throw new Error("Wrong specialist");
    exchanges.push({ slot, original, message, result });
  }
  applyDiscussion(draft, role, exchanges, initial);
}

module.exports = { handoff, respond, humanQuestion, reply, readMessage };
