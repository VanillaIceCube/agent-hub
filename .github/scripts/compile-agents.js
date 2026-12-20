"use strict";

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const YAML = require("yaml");

function compileAgent(root, kind, compile) {
  if (!["review", "triage"].includes(kind)) throw new Error("Unknown agent workflow");
  const source = `agents/shared/${kind}/codex-${kind}.md`;
  const emitted = path.join(root, `agents/shared/${kind}/codex-${kind}.lock.yml`);
  const workflow = path.join(root, `.github/workflows/codex-${kind}.lock.yml`);

  // gh-aw compares new permissions and secrets with the lock beside the source.
  // Seed that comparison without replacing the runnable workflow on failure.
  if (fs.existsSync(workflow)) fs.copyFileSync(workflow, emitted, fs.constants.COPYFILE_EXCL);
  else if (fs.existsSync(emitted)) throw new Error("Unexpected lock beside the Markdown source");
  try {
    compile(source);
    const lock = fs.readFileSync(emitted, "utf8");
    const metadata = JSON.parse(lock.split("\n", 1)[0].replace(/^# gh-aw-metadata: /, ""));
    const jobs = YAML.parse(lock)?.jobs;
    if (!jobs?.agent || !jobs.detection || metadata.compiler_version !== "v1.4.8" || metadata.strict !== true || metadata.agent_id !== "codex" ||
        /author_file|\{\{#runtime-import/.test(lock)) {
      throw new Error("Expected a strict, self-contained Codex workflow from gh-aw v1.4.8");
    }
    fs.renameSync(emitted, workflow);
  } catch (error) {
    fs.rmSync(emitted, { force: true });
    throw error;
  }
}

if (require.main === module) {
  const root = path.resolve(__dirname, "../..");
  const binary = process.argv[2];
  for (const kind of ["review", "triage"]) compileAgent(root, kind, source => {
    const args = ["compile", source, "--no-check-update", "--no-logo"];
    execFileSync(binary || "gh", binary ? args : ["aw", ...args], { cwd: root, stdio: "inherit" });
  });
}

module.exports = { compileAgent };
