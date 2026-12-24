"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { repositories } = require("../../../agents/shared/core/scripts/judeverse");
const { readPrompts } = require("../../../agents/shared/core/scripts/prompts");
const { reviewerFor, revisions } = require("../../scripts/review-context");
const { collect, dependencyEvidence, securityEvidence } = require("./review-evidence");
const { investigate, failureMessage } = require("../../../agents/shared/review/scripts/investigate");
const { fetchObjects, prepareOpenCodeWorkspace } = require("../../../agents/shared/core/scripts/opencode-container");
const shared = path.resolve(__dirname, "../../../agents/shared/review");

async function prepare(client, env, fetchRepo = fetchObjects, prepareWorkspace = prepareOpenCodeWorkspace) {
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

  const snapshot = await reviewer.readRecords?.(github, context);
  const evidence = await collect(github, context.repo, pr, env, snapshot?.linked);
  if (snapshot) {
    evidence.bookkeeping = snapshot.records;
    core.setOutput("record_hash", snapshot.hash);
  }
  const gates = JSON.parse(env.GATES);
  Object.assign(evidence, await dependencyEvidence(client, env));
  evidence.security = await securityEvidence(client, gates, env);
  const results = Object.fromEntries(Object.entries(gates).filter(([key]) => key.endsWith("_result")));
  results.build_scope = gates.build_scope;
  const gateChecks = reviewer.gateChecks?.({ gates, evidence }) || [];
  const blockers = reviewer.approvalBlockers?.({ gates, evidence }) || [];
  for (const check of gateChecks) {
    if (check.status === "failed" || check.status === "unavailable") blockers.push(check.detail);
  }
  core.setOutput("gate_checks", JSON.stringify(gateChecks));
  const eligible = blockers.length === 0;
  core.setOutput("eligible", String(eligible));
  core.setOutput("blockers", blockers.join(". "));
  fs.writeFileSync("evidence.json", JSON.stringify({ pr, siblings, run: context.runId,
    attempt: Number(env.GITHUB_RUN_ATTEMPT), results, eligible, blockers, ...evidence }, null, 2), { flag: "wx" });
  const { system, task } = readPrompts(role, "review", pr.name);
  const prompt = [
    system,
    fs.readFileSync(path.join(shared, "prompts/prompt.md"), "utf8").trim(),
    task,
    "Scorecard rows in order: " + reviewer.scorecard.checks.join(", ") + ".",
    fs.readFileSync(path.join(shared, "prompts/gateway-rules.md"), "utf8").trim(),
    `${pr.name}#${pr.number} · pr-base ${pr.base} · pr-head ${pr.head}`,
  ];
  fs.writeFileSync("review.md", prompt.join("\n\n"), { flag: "wx" });
  prepareWorkspace(path.join(env.RUNNER_TEMP, "opencode"), repo, pr);
}

async function run(env, options) {
  const raw = await investigate({
    directory: path.join(env.RUNNER_TEMP, "opencode"),
    role: env.REVIEWER,
    reviewer: reviewerFor(env.REVIEWER),
    apiKey: env.OPENAI_API_KEY,
    model: env.MODEL,
    reasoningEffort: env.REASONING_EFFORT,
    instructions: fs.readFileSync("review.md", "utf8"),
    index: JSON.parse(fs.readFileSync("evidence.json", "utf8")),
  }, options);
  fs.appendFileSync(env.GITHUB_OUTPUT, "review=" + raw + "\n");
}

if (require.main === module) {
  run(process.env).catch(error => {
    console.error("::error::" + failureMessage(error));
    process.exitCode = 1;
  });
}

module.exports = { prepare, run };
