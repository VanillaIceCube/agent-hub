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

async function reply(channel, expected, draft) {
  const { github, repo, pull, role, current } = channel;
  const question = await humanQuestion(github, repo, await current(), expected.key, role);
  if (JSON.stringify(question) !== JSON.stringify(expected)) throw new Error("Question changed");
  const previous = [...await comments(channel), ...await comments(channel, true)].filter(item =>
    author(item) && item.body?.endsWith(" " + pull.head.sha + " -->") && item.body.includes("<!-- reply "));
  if (previous.length >= limits.humanReplies ||
      previous.some(item => item.body.endsWith("<!-- reply " + question.key + " " + pull.head.sha + " -->"))) {
    throw new Error("Duplicate reply or reply limit reached");
  }
  await current();
  const body = draft.summary + "\n\n" + draft.evidence.join("\n") + "\n\n<!-- reply " + question.key + " " + pull.head.sha + " -->";
  if (question.root) {
    await github.rest.pulls.createReplyForReviewComment({ ...repo, pull_number: pull.number, comment_id: question.root, body });
  } else {
    await github.rest.issues.createComment({ ...repo, issue_number: pull.number, body: "[Question](" + question.url + ")\n\n" + body });
  }
}

const { createHash } = require("node:crypto");
const digest = text => createHash("sha256").update(text).digest("hex");
const marker = "\n\n<!-- agent-hub-discussion ";
const batch = channel => channel.run + "." + channel.attempt;

async function comments(channel, inline = false) {
  const { github, repo, pull } = channel;
  const list = inline ? github.rest.pulls.listReviewComments : github.rest.issues.listComments;
  const args = inline ? { pull_number: pull.number } : { issue_number: pull.number };
  const rows = [];
  for (let page = 1; page <= 5; page++) {
    const { data } = await list({ ...repo, ...args, page, per_page: 100 });
    rows.push(...data);
    if (data.length < 100) return rows;
  }
  throw new Error("Incomplete PR discussion");
}

function author(comment) {
  return comment.user?.type === "Bot" &&
    reviewers.find(role => taskFor(role).app === comment.performed_via_github_app?.id);
}

// GitHub identifies the App that posted each comment. Never take an identity from its text.
function message(channel, data) {
  const role = author(data);
  const index = data.body?.lastIndexOf(marker) ?? -1;
  if (!role || index < 0 || !data.body.endsWith(" -->")) return;
  const metadata = JSON.parse(Buffer.from(data.body.slice(index + marker.length, -4), "base64").toString());
  if (metadata.head !== channel.pull.head.sha) return;
  const body = data.body.slice(0, index);
  if (data.issue_url !== channel.pull.issue_url || data.created_at !== data.updated_at ||
      !body.includes(metadata.head) || digest(body) !== metadata.digest ||
      !["ask", "answer"].includes(metadata.kind) || !/^[a-f0-9]{64}$/.test(metadata.key) ||
      !Number.isInteger(metadata.turn) || metadata.turn < 1 || metadata.turn > limits.rounds ||
      !/^\d+\.\d+$/.test(metadata.batch) ||
      (metadata.kind === "ask" && (!reviewers.includes(metadata.target) || metadata.target === role))) {
    throw new Error("Untrusted handoff");
  }
  return { ...metadata, role, comment: data.id, body, html_url: data.html_url };
}

async function discussion(channel) {
  return (await comments(channel)).map(row => message(channel, row)).filter(Boolean);
}

async function readMessage(channel, slot) {
  const { data } = await channel.github.rest.issues.getComment({ ...channel.repo, comment_id: slot.comment });
  const live = message(channel, data);
  if (!live || live.comment !== slot.comment || live.role !== slot.role || live.batch !== batch(channel) ||
      live.key !== slot.key || live.kind !== slot.kind || live.digest !== slot.digest) throw new Error("Untrusted handoff");
  return live;
}

function checkQuestion(slots, question, role) {
  const asks = slots.filter(s => s.kind === "ask");
  const rounds = new Set(asks.map(s => s.batch + ":" + s.turn));
  rounds.add(question.batch + ":" + question.turn);
  const consults = new Set(asks.map(s => [s.batch, s.turn, s.target].join(":")));
  consults.add([question.batch, question.turn, question.target].join(":"));
  if (asks.length >= limits.questions || rounds.size > limits.rounds || consults.size > limits.consultations ||
      asks.some(s => s.key === question.key || (question.parent && s.parent === question.parent))) {
    throw new Error("Duplicate question or discussion limit reached");
  }
  if (question.parent) {
    const parent = asks.find(s => s.key === question.parent && s.batch === question.batch);
    if (parent?.target !== role || parent.turn + 1 !== question.turn || parent.location !== question.location ||
        !slots.some(s => s.kind === "answer" && s.key === parent.key && s.role === role)) throw new Error("Invalid follow-up");
  }
  if (question.transfer) {
    const reachable = new Set([question.target]);
    for (const target of reachable) {
      for (const ask of asks) if (ask.transfer && ask.role === target) reachable.add(ask.target);
    }
    if (reachable.has(role)) throw new Error("Circular deferral");
  }
}

async function post(channel, kind, key, body, metadata = {}) {
  const { github, repo, pull, current, role } = channel;
  const slot = { kind, key, head: pull.head.sha, batch: batch(channel), digest: digest(body), ...metadata };
  const slots = await discussion(channel);
  if (kind === "ask") checkQuestion(slots, slot, role);
  else if (!slots.some(s => s.kind === "ask" && s.batch === slot.batch && s.turn === slot.turn &&
      s.key === key && s.target === role) || slots.some(s => s.kind === "answer" && s.key === key)) {
    throw new Error("Unexpected or duplicate answer");
  }
  const tagged = body + marker + Buffer.from(JSON.stringify(slot)).toString("base64") + " -->";
  await current();
  const { data } = await github.rest.issues.createComment({ ...repo, issue_number: pull.number, body: tagged });
  if (data.body !== tagged || author(data) !== role) throw new Error("Handoff identity mismatch");
  return data;
}

function questionKey(location, text) {
  return digest(JSON.stringify([location, text.trim().toLowerCase().replace(/\s+/g, " ")]));
}

async function ask(channel, q, offer, parent, source) {
  const { pull, turn } = channel;
  const location = parent?.location || digest(JSON.stringify([q.path, q.line]));
  const key = questionKey(location, q.text);
  const context = parent ? "[Follow-up](" + source.html_url + ")" : q.path + " L" + q.line;
  const body = q.kind + " → " + taskFor(q.to).reviewer.name + " · " + pull.head.sha + "\n\n" +
    (offer ? proposal(offer) + "\n\n" : "") + context + " — " + q.text;
  await post(channel, "ask", key, body, { turn, target: q.to, location, parent: parent?.key || null,
    transfer: q.kind === "defer", material: q.material });
}

async function answer(channel, { evidence, plan }, turn) {
  const slots = (await discussion(channel)).filter(s => s.batch === batch(channel));
  const incoming = slots.filter(s => s.kind === "ask" && s.turn === turn && s.target === channel.role);
  if (turn !== evidence.turn || incoming.length !== plan.length || new Set(evidence.questions.map(q => q.key)).size !== plan.length) {
    throw new Error("Unexpected consultation");
  }
  for (const [i, { decision, text, followup, accept }] of plan.entries()) {
    const question = evidence.questions[i];
    const slot = incoming.find(s => s.key === question.key);
    if (!slot) throw new Error("Unknown question");
    const original = await readMessage(channel, slot);
    if (original.body !== question.body) throw new Error("Question changed");
    const offer = readProposal(slot, original);
    if (accept && accept !== offer?.finding.id) throw new Error("Unmatched acceptance");
    const body = decision + " · [Question](" + original.html_url + ") · " + channel.pull.head.sha +
      (accept ? " · accepted " + accept : "") + "\n\n" + text;
    const published = await post(channel, "answer", slot.key, body, { turn });
    if (followup) await ask(channel, followup, followup.kind === "defer" ? offer : null, slot, published);
  }
}

async function publishRound(channel, draft) {
  const { turn, answers } = channel;
  if (answers) await answer(channel, answers, turn - 1);
  if (turn === 1 && !draft.missing.length) {
    for (const q of draft.questions || []) {
      const finding = q.kind === "defer" && draft.findings.find(item => item.id === q.findingId);
      if (q.kind === "defer" && !finding) throw new Error("Missing proposed finding");
      await ask(channel, q, finding ? { finding, event: draft.event } : null);
    }
  }
}

async function handoff(channel, draft, now = Date.now) {
  const { role, turn } = channel;
  const slots = (await discussion(channel)).filter(s => s.batch === batch(channel));
  const asked = slots.filter(s => s.kind === "ask" && s.turn === turn);
  const active = turn < limits.rounds && asked.length > 0 && now() < channel.deadline - limits.publishingReserveMs;
  const incoming = asked.filter(s => s.target === role);
  if (!incoming.length || now() >= channel.deadline - limits.publishingReserveMs || draft.missing.length) return { active };
  const questions = [];
  for (const slot of incoming) {
    const message = await readMessage(channel, slot);
    const thread = [];
    for (let key = slot.parent; key;) {
      const parent = slots.find(s => s.kind === "ask" && s.key === key);
      const response = slots.find(s => s.kind === "answer" && s.key === key);
      if (!parent || !response || parent.turn >= slot.turn || thread.length >= (limits.rounds - 1) * 2) throw new Error("Invalid thread");
      thread.unshift((await readMessage(channel, parent)).body, (await readMessage(channel, response)).body);
      key = parent.parent;
    }
    questions.push({ key: slot.key, body: message.body, offer: readProposal(slot, message), history: thread });
  }
  return { active, task: { turn, questions, evidence: draft.evidence, findings: draft.findings } };
}

async function respond(channel, draft, answers, sleep = wait, now = Date.now) {
  const { role, current } = channel;
  if (answers) await answer(channel, answers, limits.rounds);
  const end = Math.min(channel.deadline - limits.publishingReserveMs, now() + limits.answersMs);
  let slots, questions, responses;
  // Rebuild the discussion from authenticated comments. No mutable draft passes between jobs.
  do {
    await current();
    slots = (await discussion(channel)).filter(s => s.batch === batch(channel));
    questions = slots.filter(s => s.kind === "ask");
    responses = new Map(slots.filter(s => s.kind === "answer").map(s => [s.key, s]));
    if (questions.every(q => responses.has(q.key)) || now() >= end) break;
    await sleep(Math.min(4000, end - now()));
  } while (true);
  const initial = new Map((draft.questions || []).map(q =>
    [questionKey(digest(JSON.stringify([q.path, q.line])), q.text), q]));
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

module.exports = { publishRound, handoff, respond, humanQuestion, reply, readMessage, discussion };
