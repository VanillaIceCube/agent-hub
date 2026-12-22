"use strict";

const { spawnSync } = require("node:child_process");
const { tool } = require("@openai/agents");
const { z } = require("zod");
const { filtered } = require("../scripts/repository-evidence");
const { repositories } = require("../scripts/judeverse");
const { offset, page } = require("../scripts/tool-page");

const file = z.string().min(1).max(1024).refine(value =>
  !/[\x00-\x1f\\:]/.test(value) && value.split("/").every(part => part && part !== "." && part !== ".."));

// Only read immutable bare Git objects. Never inherit model credentials or run text conversion drivers.
function git(directory, args) {
  const result = spawnSync("git", ["--no-pager", "--literal-pathspecs", "-C", directory, ...args], {
    env: { PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null" },
    encoding: "utf8", timeout: 15000, maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error?.code === "ENOBUFS") return null;
  if (args[0] === "grep" && result.status === 1) return "";
  if (result.status !== 0) throw new Error("Git lookup failed");
  return result.stdout;
}

// Preserve only literal workflow settings. Expressions, comments and credential values still go through the filter.
function sourceLine(line, patch) {
  const marker = patch && /^[ +\-]/.test(line) ? line[0] : "";
  const content = line.slice(marker.length);
  if (/^\s*(?:id-token:\s*(?:read|write|none)|persist-credentials:\s*(?:true|false))\s*$/.test(content)) {
    return line;
  }
  return marker + filtered(content);
}

function gitTools(index, reads = new Set()) {
  const siblings = repositories.filter(name => Object.hasOwn(index.siblings, name));
  const revision = z.enum(["head", "base", ...siblings]);
  const range = index.pr.base + "..." + index.pr.head;
  const nextPage = new Map();
  let changedPaths;

  // A whole diff or every individual file must be read consecutively from offset zero.
  function recordPatch({ path, offset }, result) {
    const expected = nextPage.has(path) ? nextPage.get(path) : 0;
    if (offset !== expected) {
      if (expected !== null) result.resumeOffset = expected;
      return;
    }
    if (!result.text) return;
    reads.add("patch");
    nextPage.set(path, result.nextOffset);
    if (result.nextOffset !== null) return;
    if (path === null) {
      reads.add("completePatch");
      return;
    }

    // Count both sides of renames when a reviewer reads files separately.
    if (!changedPaths) {
      const names = git("subject", ["diff", "--no-renames", "--name-only", "-z", range, "--"]);
      if (!names) return;
      changedPaths = names.split("\0").filter(Boolean);
    }
    if (changedPaths.every(name => nextPage.get(name) === null)) reads.add("completePatch");
  }

  function gitTool(name, description, parameters, command) {
    return tool({
      name, description,
      parameters: z.object({ ...parameters, offset }),
      errorFunction: () => "Lookup failed. Check the revision and literal path.",
      execute(input) {
        const ref = input.revision;
        const sibling = siblings.includes(ref);
        const directory = sibling ? "siblings/" + ref : "subject";
        const sha = sibling ? index.siblings[ref] : index.pr[ref];
        const text = git(directory, command(input, sha));
        if (text === null) return { status: "too large", hint: "Narrow the path or search." };
        if (text.includes("\0")) return { status: "binary" };
        if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/i.test(text)) return { status: "withheld" };
        const patch = input.view === "patch";
        const result = page(text.split("\n").map(line => sourceLine(line, patch)).join("\n"), input.offset);
        if (patch) recordPatch(input, result);
        return result;
      },
    });
  }

  return [
    gitTool("get_diff", "Read the PR from offset 0 through nextOffset null. If a page was skipped, continue at resumeOffset. Use path null for the whole patch or read every file separately.",
      { view: z.enum(["files", "patch"]), path: file.nullable() },
      ({ view, path }) => ["diff", "--no-ext-diff", "--no-textconv", "--no-color",
        ...(view === "files" ? ["--no-renames", "--name-status"] : ["--patch"]), range, "--", ...(path ? [path] : [])]),
    gitTool("read_file", "Read a text file at a verified revision.", { revision, path: file },
      ({ path }, sha) => ["cat-file", "blob", sha + ":" + path]),
    gitTool("list_files", "List tracked paths. Use null for the full tree.", { revision, path: file.nullable() },
      ({ path }, sha) => ["ls-tree", "-r", "--name-only", sha, "--", ...(path ? [path] : [])]),
    gitTool("search_code", "Search for literal text. Use null to search all paths.",
      { revision, text: z.string().min(1).max(256), path: file.nullable() },
      ({ text, path }, sha) => ["grep", "-n", "-I", "-F", "-e", text, sha, "--", ...(path ? [path] : [])]),
    gitTool("git_history", "Read the latest 30 commit subjects for a path or null for the whole repository.",
      { revision, path: file.nullable() },
      ({ path }, sha) => ["log", "-30", "--format=%h %s", sha, "--", ...(path ? [path] : [])]),
    gitTool("git_blame", "Identify the commit responsible for each line.", { revision, path: file },
      ({ path }, sha) => ["blame", "--no-textconv", sha, "--", path]),
  ];
}

module.exports = { gitTools };
