"use strict";

const { sentence } = require("../../core/scripts/text");
const { parseReview } = require("./verdict");
const { limits, reviewers } = require("../../core/scripts/policy");

function location(value) {
  return sentence(value.path) && !/(^\/|\\|:|(?:^|\/)\.\.(?:\/|$)|\n)/.test(value.path) &&
    Number.isSafeInteger(value.line) && value.line > 0;
}

function validQuestion(q, role) {
  return q && ["ask", "defer"].includes(q.kind) && reviewers.includes(q.to) &&
    q.to !== role && sentence(q.text) && typeof q.material === "boolean";
}

function validateDraft(draft, reviewer, { role, head, approve, major, question }) {
  if (!draft || draft.head !== head || !sentence(draft.summary) ||
      Object.keys(draft).some(key => !["head", "event", "summary", "findings", "evidence", "actions",
        "missing", "questions", "reconciliations", "major_upgrade_brief"].includes(key)) ||
      ![draft.actions, draft.evidence, draft.missing].every(a => Array.isArray(a) && a.length <= 20 && a.every(sentence)) ||
      !Array.isArray(draft.findings) || draft.findings.length > 15 ||
      !draft.findings.every(f => f && location(f) && ["high", "medium", "low"].includes(f.severity) &&
        [f.body, f.evidence, f.action].every(sentence))) throw new Error("Malformed review");
  const { questions = [] } = draft;
  if (!Array.isArray(questions) || questions.length > limits.questions ||
      questions.some(q => !validQuestion(q, role) || !location(q))) throw new Error("Invalid handoff");
  const { event, missing, findings } = draft;
  const offered = new Set();
  for (const [i, finding] of findings.entries()) {
    const id = role + "-" + (i + 1);
    if (finding.id !== undefined && finding.id !== id) throw new Error("Invalid finding ID");
    finding.id = id;
  }
  if (Buffer.byteLength(JSON.stringify(draft)) > 32000) throw new Error("Malformed review");
  for (const q of questions) {
    if (q.kind === "ask" && q.findingId === undefined) continue;
    const finding = findings.find(item => item.id === q.findingId);
    if (q.kind !== "defer" || !finding || finding.path !== q.path || finding.line !== q.line ||
        offered.has(q.findingId)) throw new Error("Invalid finding transfer");
    offered.add(q.findingId);
  }
  if (question && (event !== "COMMENT" || questions.length || findings.length || draft.reconciliations)) throw new Error("Invalid reply");
  if (event === "APPROVE" && (!approve || findings.length || missing.length)) throw new Error("Approval withheld");
  if ((!draft.evidence.length && !missing.length) || (missing.length && event !== "COMMENT") ||
      (event === "REQUEST_CHANGES" && !findings.length)) throw new Error("Missing evidence or findings");
  const result = parseReview(JSON.stringify(draft), reviewer, {
    codeqlApprovalEligible: approve, requireMajorUpgradeBrief: major && !missing.length && !question,
  });
  if (result.blocked || result.unavailable) throw new Error(result.blocked || result.unavailable);
  return draft;
}

function coverage(snapshot, reads) {
  const requirements = [["index"], ["diff"], ["checks"], ...snapshot.required.map(key => ["resource", key]),
    ...snapshot.prior.map(key => ["discussion", key])];
  return requirements.every(([kind, key]) => {
    const pages = reads.filter(r => r.kind === kind && (!key || key === r.selector));
    return pages.length && new Set(pages.map(r => r.page)).size === pages[0].pages;
  });
}

module.exports = { coverage, validateDraft, validQuestion, location };
