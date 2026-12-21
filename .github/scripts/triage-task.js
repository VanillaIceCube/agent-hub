"use strict";

const { limits, roles } = require("../../agents/shared/core/scripts/policy");
const fs = require("node:fs");
const path = require("node:path");
const { knownRepository } = require("../../agents/shared/core/scripts/judeverse");
const { digest, gateway } = require("./metering");
const { instructionsFor } = require("../../agents/shared/core/scripts/instructions");
const { taskFor } = require("./reviewers");
const { validateAnswers } = require("../../agents/shared/review/scripts/consultation");
const { validatePartition } = require("../../agents/robo-cop/triage/scripts/alert-groups");
const { validate, schema } = require("../../agents/clerk-kent/triage/scripts/classify-issue");

function binding(env) {
  const repository = env.GITHUB_REPOSITORY;
  const id = Number(env.GITHUB_REPOSITORY_ID);
  const implementation = env.IMPLEMENTATION;
  const run = Number(env.GITHUB_RUN_ID);
  const attempt = Number(env.GITHUB_RUN_ATTEMPT);
  if (!knownRepository(repository, id) || !/^[a-f0-9]{40}$/.test(implementation) ||
      ![run, attempt].every(n => Number.isSafeInteger(n) && n > 0) ||
      !roles.includes(env.ROLE)) throw new Error("Invalid triage target");
  return { repository, id, implementation, run, attempt, role: env.ROLE };
}

function writeTask(env, evidence) {
  const task = JSON.stringify({ ...binding(env), evidence });
  if (Buffer.byteLength(task) > 64000) throw new Error("Triage evidence exceeds limit");
  fs.writeFileSync("task.json", task, { flag: "wx" });
  fs.appendFileSync(env.GITHUB_OUTPUT, "digest=" + digest(task) + "\n");
}

function load(file, env) {
  const raw = fs.readFileSync(file, "utf8");
  const task = JSON.parse(raw);
  if (Buffer.byteLength(raw) > 64000 || digest(raw) !== env.TASK_DIGEST ||
      Object.entries(binding(env)).some(([key, value]) => task[key] !== value)) {
    throw new Error("Stale or foreign triage input");
  }
  return task;
}

function instructions({ role, evidence }) {
  if (role === "issues") {
    return { instructions: instructionsFor("clerk-kent", role),
      schema: schema(evidence.input.candidates.length), evidence: evidence.input };
  }
  if (role === "alerts") {
    return { instructions: instructionsFor("robo-cop", role), evidence: evidence.records };
  }
  return { instructions: instructionsFor(taskFor(role).directory, "consultation", role, evidence.turn), evidence };
}

function decision(task, candidate) {
  if (Buffer.byteLength(JSON.stringify(candidate)) > 64000) throw new Error("Oversized decision");
  if (task.role === "issues") {
    const count = task.evidence.input.candidates.length;
    validate(candidate, count);
  } else if (task.role === "alerts") {
    validatePartition(task.evidence.records, candidate);
  } else {
    validateAnswers({ ...task.evidence, role: task.role }, candidate);
  }
  return candidate;
}

function readDecision(env, directory = "candidate") {
  const task = load("evidence/task.json", env);
  const result = JSON.parse(fs.readFileSync(path.join(directory, "decision.json"), "utf8"));
  if (result.digest !== env.TASK_DIGEST) throw new Error("Foreign triage decision");
  return { evidence: task.evidence, plan: decision(task, result.plan) };
}

async function main(action, env) {
  if (action === "begin") {
    const target = binding(env);
    load("task.json", env);
    await gateway(env, "begin", { role: target.role, run: target.run, attempt: target.attempt,
      target: { ...target, digest: env.TASK_DIGEST },
      started: Date.now(), mode: "triage" });
  } else if (action === "finish") {
    readDecision(env);
    const usage = await gateway(env, "finish");
    if (!Number.isSafeInteger(usage.calls) || usage.calls < 1 || usage.calls > limits.modelCalls) throw new Error("No accounting");
    console.log(JSON.stringify({ role: env.ROLE, calls: usage.calls, reservedMicroUSD: usage.reservedMicroUSD }));
  } else if (action === "verify") {
    load("evidence/task.json", env);
  } else {
    const raw = fs.readFileSync("evidence/task.json", "utf8");
    const task = JSON.parse(raw);
    if (action === "read") console.log(JSON.stringify(instructions(task)));
    else if (action === "submit") {
      const plan = decision(task, JSON.parse(env.INPUT_CANDIDATE));
      fs.writeFileSync("decision.json", JSON.stringify({ digest: digest(raw), plan }), { flag: "wx" });
      console.log("Decision recorded.");
    } else throw new Error("Invalid triage operation");
  }
}

if (require.main === module) main(process.argv[2], process.env).catch(() => {
  console.error("Triage stopped. Check target, evidence, decision schema and metering.");
  process.exitCode = 1;
});

module.exports = { writeTask, load, instructions, decision, readDecision, main };
