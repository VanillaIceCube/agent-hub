"use strict";

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { taskFor } = require("./reviewers");

function instructions(role) {
  const { directory, reviewer } = taskFor(role);
  if (!reviewer) throw new Error("Expected a PR reviewer");
  const read = folder => fs.readFileSync(path.join(__dirname, "../../agents", folder, "prompts/codex.md"), "utf8");
  return [read(directory), read("shared/review"), ...["thread-rules", "gateway-rules"].map(name =>
    fs.readFileSync(path.join(__dirname, "../../agents/shared/review/prompts", name + ".md"), "utf8"))].join("\n");
}

function source(subject, sha, kind, selector, startLine) {
  if (!/^[a-f0-9]{40}$/.test(sha) || typeof selector !== "string" || !selector ||
      selector.length > 200 || /[\x00-\x1f\x7f]/.test(selector)) throw new Error("Invalid source selector");
  const git = args => execFileSync("git", ["--git-dir", subject, ...args], {
    timeout: 5000, maxBuffer: 4_000_000, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  });
  if (kind === "search") {
    try {
      return git(["grep", "--no-textconv", "-I", "-n", "-F", "-e", selector, sha, "--"]);
    } catch (error) {
      if (error.status === 1) return "";
      throw error;
    }
  }
  if (/[:\\]/.test(selector) || selector.split("/").some(part => !part || part === "." || part === ".."))
    throw new Error("Expected a repository-relative path");
  // Read Git objects, never follow a symlink or open a PR-supplied filesystem path.
  const text = git(["cat-file", "blob", sha + ":" + selector]);
  if (text.includes("\0")) throw new Error("Binary file");
  const lines = text.split("\n");
  if (startLine > lines.length) throw new Error("Line outside file");
  return lines.slice(startLine - 1).map((line, index) => (index + startLine) + " " + line).join("\n");
}

function inspect(root, { kind, selector, revision = "head", page = 1, startLine = 1 }) {
  if (!Number.isSafeInteger(startLine) || startLine < 1 || (kind !== "file" && startLine !== 1))
    throw new Error("Invalid start line");
  if (!["base", "head"].includes(revision) || !Number.isSafeInteger(page) || page < 1)
    throw new Error("Invalid revision or page");
  const folder = path.join(root, "evidence");
  const snapshot = JSON.parse(fs.readFileSync(path.join(folder, "snapshot.json"), "utf8"));
  const { target, discussion, role, pull, mode, question, available, reviewer } = snapshot;
  let text;
  switch (kind) {
    case "index":
      text = JSON.stringify({ target, role, pull, mode, question, available, reviewer,
        required: snapshot.required, prior: snapshot.prior, approve: snapshot.approve, complete: snapshot.complete, discussion: discussion.map(({ body, ...meta }) => meta) });
      break;
    case "discussion": {
      const item = discussion.find(entry => entry.key === selector);
      if (!item) throw new Error("Unknown discussion item");
      text = JSON.stringify(item);
      break;
    }
    case "history":
      text = execFileSync("git", ["--git-dir", path.join(root, "subject"), "log", "-12",
        "--no-show-signature", "--format=%H %s", target[revision], "--"], { encoding: "utf8", timeout: 5000 });
      break;
    case "tree":
      text = execFileSync("git", ["--git-dir", path.join(root, "subject"), "ls-tree", "-r", "--name-only",
        target[revision]], { encoding: "utf8", timeout: 5000, maxBuffer: 4000000 });
      break;
    case "resource":
      if (!Object.hasOwn(snapshot.resources, selector)) throw new Error("Unknown evidence key");
      text = JSON.stringify(snapshot.resources[selector]);
      break;
    case "checks":
    case "artifacts":
      text = JSON.stringify(snapshot[kind]);
      break;
    case "diff":
      text = fs.readFileSync(path.join(folder, "diff.txt"), "utf8");
      break;
    case "file":
    case "search":
      text = source(path.join(root, "subject"), target[revision], kind, selector, startLine);
      break;
    default:
      throw new Error("Unknown evidence kind");
  }
  const size = 12000;
  const pages = Math.max(1, Math.ceil(text.length / size));
  if (page > pages) throw new Error("Page outside result");
  const result = { kind, page, pages, head: target.head, revision: target[revision],
    data: text.slice((page - 1) * size, page * size) };
  if (kind === "index") result.instructions = instructions(snapshot.role);
  return result;
}

function handle(root, env) {
  const { deadline } = JSON.parse(fs.readFileSync(path.join(root, "evidence", "snapshot.json")));
  if (deadline && Date.now() >= deadline) throw new Error("Session expired");
  // Reserve before reading so simultaneous or invalid requests also count.
  for (let n = 1; n <= 30; n++) {
    try {
      fs.writeFileSync(path.join(root, "evidence", "request-" + n), "", { flag: "wx" });
    } catch (error) {
      if (error.code === "EEXIST") continue;
      throw error;
    }
    const result = inspect(root, {
      kind: env.INPUT_KIND, selector: env.INPUT_SELECTOR,
      revision: env.INPUT_REVISION || "head", page: Number(env.INPUT_PAGE || "1"),
      startLine: Number(env.INPUT_START_LINE || "1"),
    });
    fs.appendFileSync(path.join(root, "evidence", "reads.jsonl"), JSON.stringify({
      kind: result.kind, selector: env.INPUT_SELECTOR, page: result.page, pages: result.pages,
    }) + "\n");
    return { ...result, remaining: 30 - n };
  }
  fs.writeFileSync(path.join(root, "evidence", "exhausted"), "");
  throw new Error("Evidence call budget exhausted");
}

function initialize(env) {
  const { target, role } = JSON.parse(fs.readFileSync("evidence/snapshot.json"));
  if (env.ROLE !== role || target.head !== env.HEAD || target.base !== env.BASE ||
      env.GITHUB_REPOSITORY !== target.repository || env.TRUNCATED !== "false") throw new Error("Invalid evidence");
  fs.copyFileSync(env.DIFF_PATH, "evidence/diff.txt");
}

if (require.main === module && process.argv[2] === "--initialize") {
  initialize(process.env);
} else if (require.main === module) {
  try {
    console.log(JSON.stringify(handle(process.cwd(), process.env)));
  } catch {
    console.error("Evidence denied, unavailable or over budget. Mark the review incomplete.");
    process.exitCode = 1;
  }
}

module.exports = { handle, inspect, instructions };
