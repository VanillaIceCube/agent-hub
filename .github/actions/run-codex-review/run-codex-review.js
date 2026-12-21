"use strict";

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { owner, repositories } = require("../../../agents/shared/core/scripts/judeverse");
const { readPrompts } = require("../../../agents/shared/core/scripts/prompts");
const { reviewerFor, revisions } = require("../../scripts/review-context");
const { collect } = require("../../scripts/review-evidence");
const { filtered } = require("../../scripts/review-artifacts");
const agents = path.resolve(__dirname, "../../../agents");
const shared = path.join(agents, "shared/review/prompts");

function fetchObjects(directory, repo, refs) {
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
  fs.mkdirSync(directory, { recursive: true });
  git("init", "--bare", "--quiet", "--template=", directory);
  git("-C", directory, "-c", "credential.helper=", "-c", "http.followRedirects=false",
    "fetch", "--quiet", "--no-tags", "--no-recurse-submodules", "--no-auto-maintenance",
    `https://github.com/${owner}/${repo}.git`, ...refs);
  return git("-C", directory, "rev-parse", "FETCH_HEAD");
}

async function prepare(client, env, fetchRepo = fetchObjects) {
  const { github, context, core } = client;
  const { repo } = context.repo;
  const role = env.REVIEWER;
  const reviewer = reviewerFor(role);
  const pr = await revisions(client);
  fetchRepo("subject", repo, [pr.base + ":refs/heads/pr-base", pr.head + ":refs/heads/pr-head"]);
  const siblings = {};
  for (const sibling of repositories) {
    if (sibling !== repo) siblings[sibling] = fetchRepo("siblings/" + sibling, sibling, ["refs/heads/main:refs/heads/main"]);
  }

  const evidence = await collect(github, context.repo, pr, env);
  const gates = JSON.parse(env.GATES);
  const readEvidence = file => JSON.parse(fs.readFileSync(path.join(env.RUNNER_TEMP, file), "utf8"));
  const results = Object.fromEntries(Object.entries(gates).filter(([key]) => key.endsWith("_result")));
  const eligible = await reviewer.prepare({ client, gates, evidence, readEvidence, filtered, env });
  core.setOutput("eligible", String(eligible));
  fs.writeFileSync("evidence.json", JSON.stringify({ pr, siblings, run: context.runId,
    attempt: Number(env.GITHUB_RUN_ATTEMPT), results, eligible, ...evidence }, null, 2), { flag: "wx" });
  const home = path.join(env.RUNNER_TEMP, "review-home");
  fs.mkdirSync(home);
  fs.copyFileSync(path.join(shared, "review.toml"), path.join(home, "config.toml"));
  const { system, task } = readPrompts(role, "review", pr.name);
  const prompt = [
    system,
    fs.readFileSync(path.join(shared, "prompt.md"), "utf8").trim(),
    task,
    reviewer.gateway ? fs.readFileSync(path.join(shared, "gateway-rules.md"), "utf8").trim() : "",
    `${pr.name}#${pr.number} · pr-base ${pr.base} · pr-head ${pr.head}`,
  ];
  fs.writeFileSync("review.md", prompt.join("\n\n"), { flag: "wx" });
}

module.exports = prepare;
