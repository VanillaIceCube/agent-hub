"use strict";

const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline");
const { pipeline } = require("node:stream/promises");
const { execFileSync } = require("node:child_process");

const lockfile = "frontend/package-lock.json";
const hunkHeader = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

// GitHub supplies patches without file headers. Keep adjacent deletions and additions
// together so a thread can require an exact one-line replacement.
function* changeBlocks(patch) {
  let hunk, left, right;
  let removed = [], added = [];
  for (const line of String(patch ?? "").split(/\r?\n/)) {
    if (line.startsWith("\\")) continue; // Git's missing-final-newline marker
    if (hunk && line.startsWith("-")) {
      removed.push({ line: left++, text: line.slice(1) });
    } else if (hunk && line.startsWith("+")) {
      added.push({ line: right++, text: line.slice(1) });
    } else {
      if (removed.length || added.length) {
        yield { hunk, removed, added };
        removed = [];
        added = [];
      }
      if (hunk && line.startsWith(" ")) {
        left++;
        right++;
        continue;
      }
      const header = hunkHeader.exec(line);
      hunk = header && line;
      if (header) {
        left = Number(header[1]);
        right = Number(header[2]);
      }
    }
  }
  if (removed.length || added.length) yield { hunk, removed, added };
}

function writeGitDiff(args, destination) {
  const fd = fs.openSync(destination, "w");
  try {
    execFileSync("git", ["diff", "--no-ext-diff", "--no-textconv", "--unified=3", ...args],
      { stdio: ["ignore", fd, "inherit"] });
  } finally {
    fs.closeSync(fd);
  }
}

function reviewScope(fullBytes, excluded, empty) {
  const lines = [
    "AI REVIEW SCOPE",
    `Full diff bytes: ${fullBytes}`,
    `Generated lockfile payloads excluded: ${JSON.stringify(excluded ? [excluded] : [])}`,
  ];
  if (excluded) lines.push(
    "Excluded payloads have NOT been inspected by this AI source review. " +
    "Dependency Review and dependency malware review remain independent required gates."
  );
  if (empty) lines.push(
    "No source diff remains (lockfile-only or empty change). " +
    "Do not infer dependency safety from an empty source diff; " +
    "use the independent scanner evidence for dependency conclusions."
  );
  lines.push("DIFF LEGEND: A<number> is ADDED current RIGHT-side source; " +
    "R<number> is unchanged current context; D is DELETED old source, not active code.");
  return lines.join("\n") + "\n\n";
}

async function* numberLines(diff, scope) {
  yield scope;
  const lines = readline.createInterface({ input: fs.createReadStream(diff), crlfDelay: Infinity });
  let rightLine;
  for await (const raw of lines) {
    let line = raw;
    if (line.startsWith("diff --git ")) {
      rightLine = undefined;
    } else if (line.startsWith("@@ ")) {
      const hunk = hunkHeader.exec(line);
      rightLine = hunk ? Number(hunk[2]) : undefined;
    } else if (rightLine !== undefined) {
      if (line.startsWith("+")) line = `A${rightLine++}: ${line.slice(1)}`;
      else if (line.startsWith(" ")) line = `R${rightLine++}: ${line.slice(1)}`;
      else if (line.startsWith("-")) line = `D: ${line.slice(1)}`;
    }
    yield line + "\n";
  }
}

async function prepareDiff({ refs, maxBytes, omitLockfile, tempDir }) {
  const dir = fs.mkdtempSync(path.join(tempDir, "pr-diff."));
  const full = path.join(dir, "pr_full.diff");
  const diff = path.join(dir, "pr.diff");
  const numbered = path.join(dir, "pr_lines.diff");
  writeGitDiff(refs, full);

  // Only omit the generated lockfile if both trees contain a regular 100644 file or no entry.
  const omit = omitLockfile && refs.every(ref => {
    const entry = execFileSync("git", ["ls-tree", ref, "--", lockfile], { encoding: "utf8" });
    return !entry || entry.startsWith("100644 ");
  });
  let excluded = "";
  if (omit) {
    writeGitDiff([...refs, "--", ".", `:(exclude,top)${lockfile}`], diff);
    excluded = execFileSync("git", ["diff", "--name-only", ...refs, "--", lockfile], { encoding: "utf8" }).trim();
  } else {
    fs.copyFileSync(full, diff);
  }

  const actualBytes = fs.statSync(diff).size;
  const truncated = actualBytes > maxBytes;
  if (truncated) fs.truncateSync(diff, maxBytes);
  const scope = reviewScope(fs.statSync(full).size, excluded, actualBytes === 0);
  await pipeline(numberLines(diff, scope), fs.createWriteStream(numbered));
  return { scope, numbered, actualBytes, excluded, truncated };
}

module.exports = { changeBlocks, prepareDiff };
