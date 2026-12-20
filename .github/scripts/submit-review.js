"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { taskFor } = require("./reviewers");
const { parseReview } = require("../../agents/shared/review/scripts/verdict");

function sentence(value) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 2000 &&
    !/<!--|[\x00-\x08\x0b-\x1f]|\b(?:sk-|gh[pousr]_)[\w-]{8,}/.test(value);
}

function location(value) {
  return sentence(value.path) && !/(^\/|\\|:|(?:^|\/)\.\.(?:\/|$)|\n)/.test(value.path) &&
    Number.isSafeInteger(value.line) && value.line > 0;
}

function validQuestion(q, role) {
  return q && ["ask", "defer"].includes(q.kind) && ["code", "build", "security"].includes(q.to) &&
    q.to !== role && sentence(q.text) && typeof q.material === "boolean";
}

function validate(draft, { role, head, approve, major, question }) {
  const { reviewer } = taskFor(role);
  if (!draft || draft.head !== head || !sentence(draft.summary) ||
      Buffer.byteLength(JSON.stringify(draft)) > 32000 ||
      Object.keys(draft).some(key => !["head", "event", "summary", "findings", "evidence", "actions",
        "missing", "questions", "reconciliations", "major_upgrade_brief"].includes(key)) ||
      ![draft.actions, draft.evidence, draft.missing].every(a => Array.isArray(a) && a.length <= 20 && a.every(sentence)) ||
      !Array.isArray(draft.findings) || draft.findings.length > 15 ||
      !draft.findings.every(f => f && location(f) && ["high", "medium", "low"].includes(f.severity) &&
        [f.body, f.evidence, f.action].every(sentence))) throw new Error("Malformed review");
  const { questions = [] } = draft;
  if (!Array.isArray(questions) || questions.length > 10 ||
      questions.some(q => !validQuestion(q, role) || !location(q))) throw new Error("Invalid handoff");
  const { event, missing, findings } = draft;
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

function submit(root, raw) {
  const read = file => fs.readFileSync(path.join(root, "evidence", file), "utf8");
  const snapshot = JSON.parse(read("snapshot.json"));
  const reads = read("reads.jsonl").trim().split("\n").map(line => JSON.parse(line));
  const draft = validate(JSON.parse(raw), { ...snapshot, head: snapshot.target.head,
    major: !!snapshot.resources["upstream-major-upgrade-evidence"] });
  if ((!coverage(snapshot, reads) || !snapshot.complete || fs.existsSync(path.join(root, "evidence/exhausted"))) &&
      !draft.missing.length) throw new Error("Incomplete evidence");
  fs.writeFileSync(path.join(root, "draft.json"), JSON.stringify({
    target: snapshot.target, role: snapshot.role, draft, reads: reads.length,
  }), { flag: "wx" });
}

if (require.main === module) {
  try {
    submit(process.cwd(), process.env.INPUT_CANDIDATE);
    console.log("Draft saved for validation.");
  } catch {
    console.error("Draft rejected. Check the schema, current head and coverage.");
    process.exitCode = 1;
  }
}

module.exports = { coverage, sentence, submit, validate, validQuestion };
