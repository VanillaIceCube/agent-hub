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

function gitTools(index, reads = new Set()) {
  const siblings = repositories.filter(name => Object.hasOwn(index.siblings, name));
  const revision = z.enum(["head", "base", ...siblings]);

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
        const result = page(text.split("\n").map(filtered).join("\n"), input.offset);
        if (input.view === "patch" && result.text.trim()) reads.add("patch");
        return result;
      },
    });
  }

  return [
    gitTool("get_diff", "Inspect the PR from its merge base. Use null for all paths.",
      { view: z.enum(["files", "patch"]), path: file.nullable() },
      ({ view, path }) => ["diff", "--no-ext-diff", "--no-textconv", "--no-color",
        view === "files" ? "--name-status" : "--patch", index.pr.base + "..." + index.pr.head, "--", ...(path ? [path] : [])]),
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
