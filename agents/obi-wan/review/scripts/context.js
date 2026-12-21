"use strict";

const { constants } = require("node:buffer");
const { execFileSync, spawn, spawnSync } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs");
const path = require("node:path");
const getLockfileEvidence = require("./get-lockfile-evidence");

const totalBudget = 180_000;
const fileBudget = 30_000;
const usageBudget = 30_000;

function git(...args) {
  return execFileSync("git", args, { maxBuffer: constants.MAX_LENGTH });
}

function readPrefix(file, length) {
  const prefix = Buffer.alloc(length);
  const fd = fs.openSync(file, "r");
  try {
    const count = fs.readSync(fd, prefix, 0, length, 0);
    return prefix.subarray(0, count);
  } finally {
    fs.closeSync(fd);
  }
}

async function readBlobPrefix(oid, size, length) {
  const prefix = Buffer.alloc(length);
  if (!length) return prefix;

  const child = spawn("git", ["cat-file", "blob", oid], { stdio: ["ignore", "pipe", "inherit"] });
  const closed = once(child, "close");
  const read = async () => {
    let bytes = 0;
    for await (const chunk of child.stdout) {
      bytes += chunk.copy(prefix, bytes, 0, length - bytes);
      if (bytes === length && length < size) {
        child.kill();
        break;
      }
    }
    return bytes;
  };
  const [[status], bytes] = await Promise.all([closed, read()]);
  if (bytes !== length || (length === size && status !== 0)) {
    throw new Error(`Could not read Git blob ${oid}`);
  }
  return prefix;
}

function isText(prefix, truncated) {
  if (prefix.includes(0) || !prefix.some(byte => byte !== 10 && byte !== 13)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(prefix, { stream: truncated });
    return true;
  } catch {
    return false;
  }
}

async function appendChangedFiles(write, env) {
  const revisions = ["--end-of-options", env.BASE_SHA, env.HEAD_SHA, "--"];
  write("=== REPOSITORY FILE MAP ===\n");
  const fileMap = git("ls-files").toString("utf8").replace(/\n$/, "");
  if (fileMap) write(fileMap.split("\n").map(line => `- ${line}\n`).join(""));
  write("\n=== CHANGED FILES ===\n");
  write(git("diff", "--no-ext-diff", "--no-textconv", "--name-status", ...revisions));
  write("\n=== CURRENT CONTENTS OF CHANGED TEXT FILES ===\n");

  // Latin-1 keeps raw path bytes lossless when matching names across Git's NUL-delimited listings.
  const entries = git("ls-files", "--stage", "-z").toString("latin1").split("\0");
  const blobs = new Map();
  for (const entry of entries) {
    if (!entry.startsWith("100644 ") && !entry.startsWith("100755 ")) continue;
    const tab = entry.indexOf("\t");
    const [, oid] = entry.slice(0, tab).split(" ");
    blobs.set(entry.slice(tab + 1), oid);
  }
  const names = git("diff", "--no-ext-diff", "--no-textconv", "--name-only", "-z", "--diff-filter=ACMRT", ...revisions);
  let total = 0;
  let start = 0;
  while (start < names.length) {
    const end = names.indexOf(0, start);
    if (end === -1) throw new Error("Incomplete changed-file list from Git");
    const file = names.subarray(start, end);
    start = end + 1;

    const heading = `\n--- ${file} ---\n`;
    if (env.EXCLUDED_FILES && file.equals(Buffer.from(env.EXCLUDED_FILES))) {
      write(`${heading}[generated lockfile payload excluded; see AI REVIEW SCOPE]\n`);
      continue;
    }
    const oid = blobs.get(file.toString("latin1"));
    if (!oid) continue;

    write(heading);
    const limit = Math.min(fileBudget, totalBudget - total);
    const size = Number(git("cat-file", "-s", oid).toString("utf8"));
    const prefix = await readBlobPrefix(oid, size, Math.min(size, Math.max(8192, limit)));
    if (!isText(prefix, prefix.length < size)) {
      write("[binary or non-text file omitted]\n");
      continue;
    }
    if (!limit) {
      write("[omitted: changed-file context byte budget reached]\n");
      continue;
    }
    const payload = prefix.subarray(0, limit);
    write(payload);
    total += payload.length;
    if (payload.length < size) {
      write(`\n[truncated: ${size} bytes total, showed ${payload.length} bytes]\n`);
    }
  }
  write(`\nChanged-file context bytes included: ${total} / ${totalBudget}\n`);
}

function appendMajorUpgrade(write, env) {
  write(`\n=== DEPENDABOT MAJOR UPGRADE EVIDENCE ===\ndependency-names: ${env.DEPENDABOT_DEPENDENCY_NAMES}\n`);
  write("\n--- Externally collected upstream release evidence ---\n");
  write(fs.readFileSync(env.UPSTREAM_EVIDENCE_PATH));
  write("\n--- Repository dependency-usage evidence (tracked text, lockfiles excluded, max 30000 bytes) ---\n");

  const usageFile = path.join(env.RUNNER_TEMP, "dependency-usage-evidence.txt");
  const excluded = ["package-lock.json", "yarn.lock", "pnpm-lock.yaml", "poetry.lock", "uv.lock"]
    .map(name => `:(exclude,glob)**/${name}`);
  const fd = fs.openSync(usageFile, "w");
  try {
    for (const name of env.DEPENDABOT_DEPENDENCY_NAMES.split(",").map(value => value.trim()).filter(Boolean)) {
      fs.writeFileSync(fd, `--- exact matches for ${name} ---\n`);
      const result = spawnSync("git", ["grep", "--cached", "--no-textconv", "-I", "-n", "-i", "-F", "-e", name, "--", ".", ...excluded], {
        stdio: ["ignore", fd, "inherit"],
      });
      if (result.error) throw result.error;
      if (result.status === 1) fs.writeFileSync(fd, "[no exact tracked-text matches]\n");
      else if (result.status !== 0) throw new Error(`git grep failed (${result.signal || result.status})`);
    }
  } finally {
    fs.closeSync(fd);
  }
  const size = fs.statSync(usageFile).size;
  write(readPrefix(usageFile, Math.min(size, usageBudget)));
  if (size > usageBudget) write(`\n[truncated: dependency-usage evidence was ${size} bytes]\n`);

  write("\n--- Dependabot pull-request description (untrusted upstream evidence, max 12000 characters) ---\n");
  const characters = Array.from(env.PR_BODY);
  write(`${characters.slice(0, 12_000).join("")}\n`);
  if (characters.length > 12_000) write("[truncated: Dependabot pull-request description exceeded 12000 characters]\n");
}

module.exports = async function writeEvidence(write, env) {
  await appendChangedFiles(write, env);
  if (env.DEPENDABOT_PR === "true" && env.EXCLUDED_FILES === "frontend/package-lock.json" && env.SOURCE_DIFF_BYTES === "0") {
    const evidence = getLockfileEvidence(env);
    write("\n=== VERIFIED DEPENDABOT LOCKFILE UPDATE ===\n");
    write(JSON.stringify(evidence, null, 2));
  } else if (env.DEPENDABOT_PR === "true" && (env.DEPENDENCY_VULNERABILITY_RESULT || env.DEPENDENCY_MALWARE_RESULT)) {
    write("\n=== DEPENDABOT DEPENDENCY CHECKS ===\n");
    write(JSON.stringify({
      head: env.HEAD_SHA,
      vulnerability: env.DEPENDENCY_VULNERABILITY_RESULT || "missing",
      malware: env.DEPENDENCY_MALWARE_RESULT || "missing",
    }, null, 2));
  }
  const apiEvidence = path.join(env.RUNNER_TEMP, "auto-merge-api-evidence.json");
  if (fs.existsSync(apiEvidence)) {
    write("\n=== LIVE GITHUB API CONTRACT EVIDENCE (READ-ONLY WORKFLOW TOKEN) ===\n");
    write(fs.readFileSync(apiEvidence));
  }
  if (env.DEPENDABOT_UPDATE_TYPE === "version-update:semver-major") appendMajorUpgrade(write, env);
};
