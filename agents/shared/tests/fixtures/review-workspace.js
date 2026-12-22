"use strict";

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const { temporaryDirectory } = require("./temporary-directory");

function reviewWorkspace(t, changes = { "app.js": "original\nadded\npassword=hidden\n" }) {
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  process.chdir(temporaryDirectory(t));
  execFileSync("git", ["init", "--quiet", "--bare", "--template=", "subject"]);
  function git(args, input) {
    return execFileSync("git", ["-C", "subject", ...args], { input, encoding: "utf8" }).trim();
  }
  function snapshot(files, parent) {
    const entries = Object.entries(files).map(([name, text]) => {
      const blob = git(["hash-object", "-w", "--stdin"], text);
      return "100644 blob " + blob + "\t" + name + "\n";
    });
    const tree = git(["mktree"], entries.join(""));
    return git(["-c", "user.name=Fixture", "-c", "user.email=test@example.org", "commit-tree",
      tree, "-m", "fixture", ...(parent ? ["-p", parent] : [])]);
  }
  const base = snapshot({ "app.js": "original\n" });
  const head = snapshot(changes, base);
  const index = { pr: { head, base }, siblings: {}, eligible: true, run: 21, attempt: 2,
    runs: [{ jobs: { status: "unavailable" }, artifacts: [{ file: "evidence/artifact-44.json" }] }],
    security: { file: "evidence/security.json" } };
  fs.mkdirSync("evidence");
  fs.writeFileSync("evidence.json", JSON.stringify(index));
  fs.writeFileSync("evidence/artifact-44.json", JSON.stringify({ result: "passed" }));
  return index;
}

module.exports = { reviewWorkspace };
