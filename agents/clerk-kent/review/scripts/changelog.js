"use strict";

const changelogCheck = 4;
const kinds = ["missing", "dependency_impact", "correction", "dangerous"];
const changelogSchema = {
  anyOf: [
    { type: "null" },
    {
      type: "object", additionalProperties: false, required: ["kind", "evidence"],
      properties: { kind: { type: "string", enum: kinds }, evidence: { type: ["string", "null"] } },
    },
  ],
};

function validateFinding({ check, path, changelog }) {
  if (check !== changelogCheck) {
    if (changelog !== null || path === "CHANGELOG.md") throw new Error("Invalid changelog check.");
    return;
  }
  if (!kinds.includes(changelog?.kind) || Object.keys(changelog).length !== 2 ||
      (changelog.evidence !== null && typeof changelog.evidence !== "string")) {
    throw new Error("Invalid changelog finding.");
  }
}

function mayPass(review) {
  return review.verdict === "REQUEST_CHANGES" && !review.findings.some(item => item.blocking && !item.changelog);
}

// A manifest can also change commands, prerequisites or build configuration.
// Only accept complete replacements of version constraints or image pins.
function dependencyOnly(file) {
  const { filename, patch, additions, deletions } = file;
  if (file.status !== "modified" || file.previous_filename || !patch || !additions || !deletions) return false;
  const lines = patch.split("\n");
  const before = lines.filter(line => line.startsWith("-"));
  const after = lines.filter(line => line.startsWith("+"));
  if (before.length !== deletions || after.length !== additions) return false;
  if (/(^|\/)(package-lock\.json|uv\.lock)$/.test(filename)) return true;
  if (additions !== deletions) return false;

  let pattern;
  if (/(^|\/)package\.json$/.test(filename)) {
    pattern = /^(\s*"[^"]+":\s*"[~^]?)\d+\.\d+\.\d+(?:-[\w.-]+)?(",?)$/;
  } else if (/(^|\/)pyproject\.toml$/.test(filename)) {
    pattern = /^(\s*"[\w.-]+(?:\[[\w,.-]+\])?==)\d+(?:\.\d+)+(",?)$/;
  } else if (/(^|\/)(Dockerfile(?:\.hotswap)?|compose\.ya?ml)$/.test(filename)) {
    pattern = /^(\s*(?:FROM\s+|image:\s*)[\w./-]+)(?=[:@])(?::[\w.-]+)?(?:@sha256:[a-f0-9]{64})?(\s+AS\s+[\w-]+)?$/i;
  } else {
    return false;
  }
  return before.every((line, i) => {
    const oldPin = pattern.exec(line.slice(1));
    const newPin = pattern.exec(after[i].slice(1));
    return oldPin && newPin && oldPin[1] === newPin[1] && oldPin[2] === newPin[2];
  });
}

async function routineScope({ pr, pullFiles }) {
  if (!pr.dependabot || !pr.changedFiles) return false;
  const files = await pullFiles();
  return files.length === pr.changedFiles && new Set(files.map(file => file.filename)).size === files.length &&
    files.every(dependencyOnly);
}

async function readChangelog({ github, context, pr }) {
  try {
    const { data } = await github.rest.repos.getContent({ ...context.repo, path: "CHANGELOG.md", ref: pr.head });
    if (data.encoding === "base64") return Buffer.from(data.content, "base64").toString("utf8").split(/\r?\n/);
  } catch (error) {
    if (error.status !== 404) throw error;
  }
  return [];
}

async function applyPolicy(review, client) {
  const findings = review.findings.filter(item => item.changelog);
  if (!findings.length || review.verdict === "INCOMPLETE") return;

  const routine = findings.some(item => item.changelog.kind === "missing") && await routineScope(client);
  let entries;
  const skip = new Set();
  let changed = false;
  for (const finding of findings) {
    const { kind, evidence } = finding.changelog;
    const missing = kind === "missing" || kind === "dependency_impact";
    if (missing && (!evidence?.trim() || (routine && kind === "missing"))) {
      skip.add(finding);
      continue;
    }
    if (missing || finding.path !== "CHANGELOG.md") {
      finding.path = finding.line = null;
    }
    let dangerous = false;
    if (finding.blocking && kind === "dangerous" && evidence?.trim()) {
      entries ??= await readChangelog(client);
      const quote = finding.quote.trim();
      dangerous = finding.line === null
        ? entries.some(line => line.trim() === quote)
        : entries[finding.line - 1]?.trim() === quote;
    }
    if (finding.blocking !== dangerous) changed = true;
    finding.blocking = dangerous;
  }

  if (!changed && !skip.size) return;
  review.findings = review.findings.filter(item => !skip.has(item));
  const remaining = review.findings.filter(item => item.changelog);
  const blocked = review.findings.some(item => item.blocking);
  if (!remaining.length) {
    review.checks[changelogCheck - 1] = { status: "not_applicable", detail: "No reader impact was demonstrated." };
  } else if (!remaining.some(item => item.blocking)) {
    review.checks[changelogCheck - 1] = { status: "suggestion", detail: "The suggested changelog edits are optional." };
  }
  if (blocked) {
    review.summary = "Please address the blocking findings below.";
  } else if (review.findings.length || review.general_suggestion) {
    review.verdict = "COMMENT";
    review.summary = "I have optional suggestions for this change.";
  } else {
    review.verdict = "APPROVE";
    review.summary = "I found no bookkeeping concerns.";
  }
}

module.exports = { changelogSchema, validateFinding, mayPass, applyPolicy };
