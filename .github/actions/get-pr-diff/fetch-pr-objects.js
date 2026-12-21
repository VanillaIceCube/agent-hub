"use strict";

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const {
  BASE_SHA, HEAD_SHA, GITHUB_REPOSITORY, GITHUB_SERVER_URL, GITHUB_WORKSPACE, READ_TOKEN,
  ...gitEnv
} = process.env;
if (![BASE_SHA, HEAD_SHA].every(sha => /^[a-f0-9]{40}$/.test(sha))) {
  throw new Error("Expected full base and head commit SHAs.");
}

const subject = path.join(GITHUB_WORKSPACE, "subject");
const remote = new URL(`/${GITHUB_REPOSITORY}.git`, GITHUB_SERVER_URL).href;
const auth = `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${READ_TOKEN}`).toString("base64")}`;
console.log(`::add-mask::${auth}`);

fs.mkdirSync(subject);
const git = (args, env = gitEnv) => execFileSync("git", args, { cwd: subject, env, stdio: "inherit" });
git(["init", "--bare", "--quiet", "--template="]);
git([
  `--config-env=http.${remote}.extraheader=REVIEW_GIT_AUTH`,
  "-c", "credential.helper=", "-c", "http.followRedirects=false",
  "fetch", "--quiet", "--no-tags", "--no-recurse-submodules", "--no-auto-maintenance",
  "--depth=12", remote, BASE_SHA, HEAD_SHA,
], { ...gitEnv, GIT_TERMINAL_PROMPT: "0", REVIEW_GIT_AUTH: auth });

// Populate the bare index for tracked-file searches. Git never writes a PR worktree.
git(["read-tree", HEAD_SHA]);
