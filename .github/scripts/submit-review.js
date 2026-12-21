"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { taskFor } = require("./reviewers");
const { coverage, validateDraft } = require("../../agents/shared/review/scripts/draft");

function validate(draft, { role, target, approve, major, mode }) {
  return validateDraft(draft, taskFor(role).reviewer, {
    role, head: target.head, approve: approve === true, major: major === true, question: mode === "reply",
  });
}

function submit(root, raw) {
  const read = file => fs.readFileSync(path.join(root, "evidence", file), "utf8");
  const snapshot = JSON.parse(read("snapshot.json"));
  if (!(Date.now() < snapshot.deadline)) throw new Error("Session expired");
  const reads = read("reads.jsonl").trim().split("\n").map(line => JSON.parse(line));
  const draft = validate(JSON.parse(raw), snapshot);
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

module.exports = { submit, validate };
