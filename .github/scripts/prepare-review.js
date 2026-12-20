"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { owner, repositories } = require("../../agents/shared/core/scripts/judeverse");
const { taskFor } = require("./reviewers");

const { clip, identity } = require("../../agents/shared/review/scripts/discussion");
const getLockfileEvidence = require("../../agents/obi-wan/review/scripts/get-lockfile-evidence");

const ids = {
  "agent-hub": 1474964210, infrastructure: 1414122449, "fullstack-template": 1313249501,
  notoli: 969730279, macromapper: 1313135892, "mera-mera-no-mi-chest": 1490598486,
};

function knownRepository(repository, id) {
  return repositories.some(repo => repository === owner + "/" + repo && ids[repo] === id);
}

function validateTarget({ repository, base, head, id, pr, run, attempt }) {
  if (!knownRepository(repository, id) ||
      ![base, head].every(sha => typeof sha === "string" && /^[0-9a-f]{40}$/.test(sha)) ||
      ![id, pr, run, attempt].every(n => Number.isSafeInteger(n) && n > 0)) {
    throw new Error("Invalid review target");
  }
}

// The trusted caller supplies the target and read-only transport. No URL or token from the model.
async function collectEvidence(c, read) {
  validateTarget(c);
  const get = route => read(c.repository + "/" + route);
  const pr = await get("pulls/" + c.pr);
  const matches = ref => ref.repo?.id === c.id && ref.repo.full_name === c.repository && ref.repo.private === false;
  if (pr.state !== "open" || pr.number !== c.pr || !matches(pr.base) || !matches(pr.head) ||
      pr.head.sha !== c.head || pr.base.sha !== c.base) throw new Error("PR changed");

  const runPath = "actions/runs/" + c.run;
  const run = await get(runPath);
  if (run.id !== c.run || run.repository?.id !== c.id || run.event !== "pull_request" ||
      run.head_sha !== c.head || run.run_attempt !== c.attempt || run.path !== ".github/workflows/ci-orchestrator.yml" ||
      !["in_progress", "completed"].includes(run.status) || !Number.isFinite(Date.parse(run.created_at))) {
    throw new Error("Unexpected workflow evidence");
  }

  if (c.tested && c.tested !== c.head) {
    const merge = await get("commits/" + c.tested);
    if (merge.sha !== c.tested || merge.parents?.length !== 2 ||
        merge.parents[0].sha !== c.base || merge.parents[1].sha !== c.head) throw new Error("Wrong merge parents");
  }
  const jobs = await get(runPath + "/attempts/" + c.attempt + "/jobs?per_page=100");
  if (!jobs.jobs.length || jobs.jobs.length !== jobs.total_count || jobs.jobs.some(job =>
    job.run_id !== c.run || job.run_attempt !== c.attempt || job.head_sha !== c.head)) {
    throw new Error("Missing, partial or mismatched jobs");
  }
  // Exclude the reviewers themselves and downstream aggregate jobs.
  const checks = jobs.jobs.filter(job => !/^(AI (Code|Security|Build Sheriff) Review|Required CI|Auto Merge)\b|reviewer|obi-wan|lint eastwood|robocop/i.test(job.name))
    .map(({ id, name, status, conclusion, check_run_url, html_url }) =>
      ({ id, name, status, conclusion, check_run_url, html_url }));

  const inventory = await get(runPath + "/artifacts?per_page=100");
  if (inventory.artifacts.length !== inventory.total_count) throw new Error("Partial artifact index");
  const artifacts = inventory.artifacts.map(({ id, name, expired, size_in_bytes, digest, workflow_run }) => {
    if (workflow_run?.id !== c.run || workflow_run.head_sha !== c.head) throw new Error("Wrong artifact run");
    // A run can contain artifacts from several attempts. Never infer attempt from a filename.
    return { id, name, expired, size_in_bytes, digest, attempt: "unverified" };
  });

  const discussion = [];
  for (const [kind, route] of [
    ["review", "pulls/" + c.pr + "/reviews"],
    ["inline", "pulls/" + c.pr + "/comments"],
    ["comment", "issues/" + c.pr + "/comments"],
  ]) {
    const items = await get(route + "?per_page=100");
    if (!Array.isArray(items) || items.length >= 100) throw new Error("Incomplete discussion");
    for (const item of items) {
      const timestamp = item.updated_at || item.submitted_at || item.created_at;
      const body = String(item.body || "");
      discussion.push({
        key: kind + "-" + item.id, author: item.user?.login, authorId: item.user?.id, timestamp, state: item.state,
        commit: item.commit_id, root: item.in_reply_to_id, path: item.path,
        body: clip(body, 8000), truncated: Buffer.byteLength(body) > 8000,
      });
    }
  }
  return { target: c, checks, artifacts, discussion, pull: {
    title: clip(pr.title, 300), description: clip(pr.body, 8000), author: pr.user?.login,
    url: pr.html_url, truncated: Buffer.byteLength(pr.body || "") > 8000,
  } };
}

function prerequisites(role, repo) {
  const scans = ["dependency_vulnerability_result", "dependency_malware_result"];
  if (role === "code") return ["agent-hub", "infrastructure"].includes(repo) ? [] : scans;
  if (role === "build") return ["lint_result", "test_result"];
  return ["codeql_result", "secret_scan_result", ...scans.slice(0, repo === "infrastructure" ? 1 : 2)];
}

function resourcesFor(role, target, inputs, env) {
  const repo = target.repository.split("/")[1];
  const resources = { gates: Object.fromEntries(prerequisites(role, repo).map(key => [key, inputs[key] || "missing"])) };
  if (role === "build") {
    for (const key of ["lint_evidence", "test_evidence"]) {
      const report = JSON.parse(inputs[key] || "{}");
      resources[key] = Object.fromEntries(Object.entries(report)
        .filter(([k]) => /_(log|status)$/.test(k)).map(([k, value]) => [k, clip(value, 8000)]));
    }
  }
  for (const name of ["security-evidence", "upstream-major-upgrade-evidence", "auto-merge-api-evidence"]) {
    const file = path.join(env.RUNNER_TEMP, name + ".json");
    if (fs.existsSync(file)) resources[name] = JSON.parse(fs.readFileSync(file, "utf8"));
  }
  if (role === "code" && env.DEPENDABOT_PR === "true") {
    resources.dependencies = JSON.parse(env.UPDATED_DEPENDENCIES_JSON || "[]");
    if (!resources.dependencies.length) throw new Error("Missing dependency metadata");
    if (env.EXCLUDED_FILES === "frontend/package-lock.json" && env.SOURCE_DIFF_BYTES === "0") {
      const cwd = process.cwd();
      try {
        process.chdir(path.join(cwd, "subject"));
        resources.lockfile = getLockfileEvidence({ ...env, BASE_SHA: target.base, HEAD_SHA: target.head,
          DEPENDENCY_VULNERABILITY_RESULT: inputs.dependency_vulnerability_result,
          DEPENDENCY_MALWARE_RESULT: inputs.dependency_malware_result });
      } finally {
        process.chdir(cwd);
      }
    }
  }
  return resources;
}

async function prepare({ github, context, core, app }, env) {
  const { ROLE: role, GITHUB_REPOSITORY: repository } = env;
  const task = taskFor(role);
  const pr = context.payload.pull_request;
  const target = { repository, id: context.payload.repository.id, base: pr.base.sha, head: pr.head.sha,
    pr: pr.number, run: context.runId, attempt: context.review.attempt, tested: context.sha,
    workflow: env.WORKFLOW_SHA };
  if (!/^[a-f0-9]{40}$/.test(target.tested) || !/^[a-f0-9]{40}$/.test(target.workflow) ||
      Number(env.APP_ID) !== task.app) throw new Error("Unverified workflow or App");
  if (env.TRUNCATED !== "false") throw new Error("Diff budget exceeded");
  const snapshot = await collectEvidence(target, async route =>
    (await github.request("GET /repos/" + route)).data);
  const reviewer = await identity(app, env.APP_SLUG);
  const inputs = JSON.parse(env.REVIEW_INPUTS);
  const resources = resourcesFor(role, target, inputs, env);
  const { collectSupplement } = require("./review-resources");
  Object.assign(resources, await collectSupplement({ github, context, snapshot, ids, role, env }));
  if (context.review.mode !== "standard") {
    const names = { lint_result: /^Lints?\b|^Workflow lint/, test_result: /^Tests\b|^Workflow lint/,
      dependency_vulnerability_result: /^Vulnerability\b/, dependency_malware_result: /^Malware\b/,
      secret_scan_result: /^Secret scan\b/, codeql_result: /^CodeQL\b/ };
    for (const key of Object.keys(resources.gates)) {
      const matches = snapshot.checks.filter(check => names[key].test(check.name));
      resources.gates[key] = matches.length && matches.every(job => job.conclusion === "success") ? "success" : "missing";
    }
  }
  const required = ["gates", ...["security-evidence", "lockfile", "upstream-major-upgrade-evidence",
    "dependencies", "auto-merge-api-evidence"].filter(key => key in resources)];
  if (role === "security" && !resources["security-evidence"]) throw new Error("Missing scanner evidence");
  if (env.MAJOR === "true" && !resources["upstream-major-upgrade-evidence"]) throw new Error("Missing release evidence");
  if (role === "build") {
    for (const key of ["lint", "test"]) {
      if (resources.gates[key + "_result"] === "failure") required.push(key + "_evidence");
    }
  }
  if (inputs.profile && inputs.profile !== "none") {
    const sandbox = JSON.parse(Buffer.from(env.SANDBOX, "base64"));
    if (sandbox.head !== target.head || sandbox.profile !== inputs.profile || typeof sandbox.passed !== "boolean") {
      throw new Error("Unverified sandbox evidence");
    }
    resources.sandbox = sandbox;
    required.push("sandbox");
  }
  const prior = snapshot.discussion.filter(item => item.authorId === reviewer.id &&
    item.author === reviewer.login && (item.key.startsWith("inline-") || item.state === "CHANGES_REQUESTED"));
  // Agent Hub exposes contract tests and workflow lint in a single upstream job.
  if (role === "build" && target.repository === owner + "/agent-hub" && !inputs.test_evidence) {
    resources.test_evidence = Object.fromEntries(Object.entries(resources.lint_evidence)
      .filter(([key]) => key.startsWith("test_")));
  }
  const complete = Object.values(resources.gates).every(value => ["success", "failure"].includes(value)) &&
    !prior.some(item => item.truncated) && !snapshot.pull.truncated &&
    required.every(key => !key.endsWith("_evidence") || Object.keys(resources[key]).some(k => k.endsWith("_log") && resources[key][k]));
  const approve = complete && resources.sandbox?.passed !== false && Object.values(resources.gates).every(value => value === "success") &&
    (role !== "security" || env.CODEQL_OK === "true");
  const { mode, question } = context.review;
  const envelope = { ...snapshot, role, reviewer, mode, deadline: context.review.started + 600000, resources, available: Object.keys(resources),
    required, prior: prior.map(item => item.key), approve, complete, question };
  const serialized = JSON.stringify(envelope, (k, value) => typeof value === "string" ? clip(value, 32000) : value);
  if (Buffer.byteLength(serialized) > 1500000) throw new Error("Evidence exceeded budget");
  fs.writeFileSync("snapshot.json", serialized, { flag: "wx" });
  core.setOutput("implementation", target.workflow);
  core.setOutput("evidence_run", target.run);
  core.setOutput("evidence_attempt", target.attempt);
  core.setOutput("major", env.MAJOR === "true");
  core.setOutput("codeql", env.CODEQL_OK === "true");
  core.setOutput("question", JSON.stringify(question));
  core.setOutput("approve", approve);
  core.setOutput("complete", complete);
  core.setOutput("bot", reviewer.login);
  core.setOutput("bot_id", reviewer.id);
}

module.exports = { knownRepository, collectEvidence, prepare, prerequisites, resourcesFor, validateTarget };
