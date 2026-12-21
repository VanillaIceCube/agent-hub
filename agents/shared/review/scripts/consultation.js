"use strict";

const { limits } = require("../../core/scripts/policy");
const { sentence } = require("../../core/scripts/text");
const { validQuestion, location } = require("./draft");

// Only verified App comments carry a proposal between jobs. Quote each field
// separately so line breaks in a finding cannot create another field.
function proposal({ finding, event }) {
  const quote = value => "> " + value.replaceAll("\n", "\n> ");
  return [
    "**" + finding.id + "** · " + finding.severity + " · " + event,
    quote(finding.path + " L" + finding.line),
    quote(finding.body), quote(finding.evidence), quote(finding.action),
  ].join("\n\n");
}

function readProposal(slot, message) {
  if (!slot.transfer || slot.kind !== "ask") return null;
  const [, header, where, body, evidence, action] = message.body.split("\n\n");
  const match = /^\*\*([a-z]+-[1-9]\d*)\*\* · (high|medium|low) · (COMMENT|REQUEST_CHANGES)$/.exec(header);
  const target = /^> (.+) L([1-9]\d*)$/.exec(where);
  if (!match || !target) throw new Error("Malformed proposed finding");
  const unquote = value => value?.replace(/^> /gm, "");
  const finding = { id: match[1], severity: match[2], path: target[1], line: Number(target[2]),
    body: unquote(body), evidence: unquote(evidence), action: unquote(action) };
  if (!location(finding) || ![finding.body, finding.evidence, finding.action].every(sentence)) {
    throw new Error("Invalid proposed finding");
  }
  return { finding, event: match[3] };
}

function validateAnswers(evidence, answers) {
  if (!Array.isArray(answers) || !answers.length || answers.length > limits.questions ||
      answers.length !== evidence.questions.length) throw new Error("Invalid specialist response");
  for (const [i, item] of answers.entries()) {
    if (!["clear", "concern", "unknown"].includes(item?.decision) || !sentence(item.text) ||
        Object.keys(item).some(k => !["decision", "text", "followup", "accept"].includes(k))) {
      throw new Error("Invalid specialist response");
    }
    const offered = evidence.questions[i].offer?.finding.id;
    if ("accept" in item && (!offered || item.accept !== offered || item.decision !== "concern" || "followup" in item)) {
      throw new Error("Invalid finding acceptance");
    }
    if ("followup" in item) {
      const q = item.followup;
      if (!Number.isInteger(evidence.turn) || evidence.turn < 1 || evidence.turn >= limits.rounds || !validQuestion(q, evidence.role) ||
          (q.kind === "defer" && !offered) ||
          Object.keys(q).some(k => !["kind", "to", "material", "text"].includes(k))) {
        throw new Error("Invalid specialist follow-up");
      }
    }
  }
}

function acceptedId(message) {
  return /^concern · .* · accepted ([a-z]+-[1-9]\d*)$/.exec(message?.body.split("\n")[0])?.[1];
}

function verifiedTransfers(exchanges) {
  const accepted = new Map();
  const offers = new Map();
  for (const { slot, original, result, message } of exchanges) {
    const offer = readProposal(slot, original);
    if (offer) offers.set(slot.key, { ...offer, slot, result });
    const id = acceptedId(message);
    if (!id) continue;
    if (!offer || offer.finding.id !== id || accepted.has(id) || !result || result.role !== slot.target) {
      throw new Error("Unverified finding acceptance");
    }
    accepted.set(id, { ...offer, owner: result.role, message });
  }
  return { offers, accepted };
}

function applyDiscussion(draft, role, exchanges, pending) {
  const { offers, accepted } = verifiedTransfers(exchanges);
  const originalEvent = draft.event;
  const incoming = [];
  const outgoing = [];
  for (const { slot, original, result, message } of exchanges) {
    const q = slot.role === role && !slot.parent ? pending.get(slot.key) : null;
    if (q) pending.delete(slot.key);
    const offer = offers.get(slot.key);
    if (offer && slot.parent) {
      const parent = offers.get(slot.parent);
      if (!parent || parent.result?.role !== slot.role || parent.slot.target !== slot.role ||
          proposal(parent) !== proposal(offer)) throw new Error("Invalid forwarded finding");
    } else if (offer && (!offer.finding.id.startsWith(slot.role + "-") ||
               (slot.role === role && q?.findingId !== offer.finding.id))) {
      throw new Error("Unmatched original proposal");
    }
    const transfer = offer && accepted.get(offer.finding.id);
    if (slot.role === role && message) draft.evidence.push("Specialist response " + message.html_url);
    if (transfer) {
      if (proposal(offer) !== proposal(transfer)) throw new Error("Changed finding");
      if (q) {
        const index = draft.findings.findIndex(item => item.id === q.findingId);
        if (index < 0 || proposal({ finding: draft.findings[index], event: originalEvent }) !== proposal(offer)) {
          throw new Error("Unmatched finding");
        }
        draft.findings.splice(index, 1);
        outgoing.push(transfer);
      }
      if (transfer.owner === role && acceptedId(message)) incoming.push(transfer);
      continue;
    }
    if (slot.material && !message) {
      draft.missing.push("Missing specialist response — " + original.html_url);
      continue;
    }
    if (message?.body.startsWith("clear ·")) continue;
    if (message?.body.startsWith("concern ·") && result.role === role && draft.event === "APPROVE") {
      draft.missing.push("Specialist concern — " + message.html_url);
    }
    // A specialist opinion alone cannot withdraw a formal objection.
    if (q?.kind === "defer" && message?.body.startsWith("concern ·")) continue;
    if (slot.role === role && (slot.material || (message && draft.event === "APPROVE"))) {
      draft.missing.push("Needs human review — " + original.html_url);
    }
  }
  for (const q of pending.values()) if (q.material) draft.missing.push("Needs human review — " + q.text);
  // Remove outgoing findings before merging incoming ones, independent of comment order.
  const retained = draft.findings?.length;
  if (outgoing.length && !retained) {
    draft.event = "COMMENT";
    draft.summary = outgoing.map(({ finding, owner, message }) =>
      "The " + owner + " reviewer [accepted " + finding.id + "](" + message.html_url + ").").join(" ");
  }
  for (const { finding: f, event, message } of incoming) {
    if (!draft.findings.some(item => item.path === f.path && item.line === f.line && item.body === f.body &&
        item.evidence === f.evidence && item.action === f.action && item.severity === f.severity)) draft.findings.push(f);
    draft.evidence.push("Accepted " + f.id + " — " + message.html_url);
    if (event === "REQUEST_CHANGES") draft.event = "REQUEST_CHANGES";
    else if (draft.event === "APPROVE") draft.event = "COMMENT";
  }
  if (incoming.length && !retained) {
    // Use the specialist's own explanation instead of their pre-consultation clean verdict.
    draft.summary = incoming[0].message.body.split("\n\n").slice(1).join("\n\n").trim() || incoming[0].finding.body;
  }
}

module.exports = { proposal, readProposal, validateAnswers, applyDiscussion };
