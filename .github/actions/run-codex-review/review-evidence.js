"use strict";

const fs = require("node:fs");
const { download, inspectArtifact } = require("./review-artifacts");
const { filtered, cleanEvidence, repositoryEvidence } = require("../../../agents/shared/core/scripts/repository-evidence");
const getSecurityEvidence = require("../../../agents/shared/review/scripts/get-security-evidence");
const { owner, repositories } = require("../../../agents/shared/core/scripts/judeverse");
const getAutoMergeEvidence = require("../../../agents/shared/review/scripts/get-auto-merge-evidence");
const { readUpstreamMajorUpgradeEvidence } = require("../../../agents/shared/review/scripts/get-major-upgrade-evidence");

function failure(error) {
  if ([401, 403].includes(error.status)) return "denied";
  if ([404, 410].includes(error.status)) return "missing";
  return ["denied", "missing", "size limit", "unsafe entry", "budget exhausted"].includes(error.message)
    ? error.message : "unavailable";
}

async function optional(read) {
  try {
    return await read();
  } catch (error) {
    return { status: failure(error) };
  }
}

// Production and service data enter only through short-lived, operator-provided facts.
const flag = value => typeof value === "boolean";
const count = value => Number.isSafeInteger(value) && value >= 0;
const measurement = value => Number.isFinite(value) && value >= 0;
const facts = {
  container: { imageMatches: flag, restarts: count, ready: flag, cpuPercent: measurement, memoryPercent: measurement },
  ingress: {
    redirectLayer: value => ["cloudflare", "nginx", "none"].includes(value),
    upstreamStatus: value => Number.isInteger(value) && value >= 100 && value <= 599,
    tlsValid: flag, dnsMatches: flag, cacheHit: flag, errors: count,
  },
  storage: { pendingMigrations: count, backupAgeMinutes: measurement, schemaMatches: flag },
  mail: { sent: count, bounces: count },
  oauth: { discoveryPassed: flag },
  mcp: { syntheticPassed: flag },
  costs: { runnerMinutes: measurement, microUSD: count, tokens: count },
};

function validFacts(operation, values) {
  if (typeof operation !== "string" || !Object.hasOwn(facts, operation)) return false;
  if (!values || typeof values !== "object" || Array.isArray(values)) return false;
  const rules = facts[operation];
  const keys = Object.keys(values);
  return keys.length > 0 && keys.every(key => Object.hasOwn(rules, key) && rules[key](values[key]));
}

function diagnostics(value, pr, now = Date.now()) {
  if (!value) return [];
  let records;
  try {
    records = JSON.parse(value);
  } catch {
    console.warn("Ignoring REVIEW_DIAGNOSTICS because it is not valid JSON.");
    return [];
  }
  if (!Array.isArray(records) || records.length > 30) {
    console.warn("Ignoring REVIEW_DIAGNOSTICS because it must be a list of up to 30 observations.");
    return [];
  }
  const accepted = [];
  for (const record of records) {
    if (!record || typeof record !== "object") continue;
    const { service, environment, head, operation, observedAt, expires, windowMinutes, values } = record;
    if (service !== pr.name || head !== pr.head || environment !== "production") continue;
    if (typeof observedAt !== "string" || typeof expires !== "string") continue;
    const at = Date.parse(observedAt);
    const until = Date.parse(expires);
    if (!(at <= now && now < until && until - at <= 3600000)) continue;
    if (!Number.isInteger(windowMinutes) || windowMinutes < 1 || windowMinutes > 60) continue;
    if (!validFacts(operation, values)) continue;
    accepted.push({ service, head, environment, operation, observedAt: new Date(at).toISOString(),
      expires: new Date(until).toISOString(), windowMinutes, values });
  }
  const rejected = records.length - accepted.length;
  if (rejected) console.warn("Ignored invalid, stale or unrelated REVIEW_DIAGNOSTICS observations: " + rejected);
  return accepted;
}

async function repositoryContext(github, target, pr, env) {
  const read = (route, select) => optional(async () => select((await github.request("GET /repos/{owner}/{repo}/" + route, target)).data));
  const [rules, protection, permissions, releases, deployments, linked] = await Promise.all([
    ...["rules", "protection", "permissions"].map(topic => repositoryEvidence(pr.name, env.READ_TOKEN, topic)),
    read("releases", list => list.slice(0, 10).map(({ tag_name, published_at }) => ({ tag: filtered(tag_name), published_at }))),
    read("deployments", list => list.slice(0, 10).map(({ id, environment, sha, created_at }) =>
      ({ id, environment: filtered(environment), sha, created_at }))),
    optional(async () => {
      const data = await github.graphql(`query($owner:String!, $repo:String!, $number:Int!) {
        repository(owner:$owner,name:$repo) { pullRequest(number:$number) {
          closingIssuesReferences(first:10) { nodes { number title body repository { nameWithOwner isPrivate }
            issueFieldValues(first:10) { nodes { ... on IssueFieldSingleSelectValue {name} } }
            status { name }
          } }
        } }
      }`, { ...target, number: pr.number });
      return data.repository.pullRequest.closingIssuesReferences.nodes
        .filter(issue => !issue.repository.isPrivate && repositories.some(repo => owner + "/" + repo === issue.repository.nameWithOwner))
        .map(issue => ({ repository: issue.repository.nameWithOwner, number: issue.number,
          title: filtered(issue.title), fields: issue.issueFieldValues.nodes, status: issue.status?.name,
          description: filtered(issue.body.split("<details>")[0]).slice(0, 12000) }));
    }),
  ]);
  return { rules, protection, permissions, releases, deployments, linked };
}

async function jobEvidence(github, target, run, read) {
  const jobs = await optional(() => github.paginate(github.rest.actions.listJobsForWorkflowRun,
    { ...target, run_id: run.id, filter: "all", per_page: 100 }));
  if (!Array.isArray(jobs)) return jobs;
  const results = [];
  for (const job of jobs) {
    if (typeof job?.name !== "string" || job.run_id !== run.id || job.head_sha !== run.head_sha) continue;
    if (!Number.isSafeInteger(job.id) || !Number.isSafeInteger(job.run_attempt) ||
        job.run_attempt < 1 || job.run_attempt > run.run_attempt) continue;
    const build = /^(?:Tests? \/|Lints? \/|Build |Automation tests)/i.test(job.name);
    const scan = /^(?:CodeQL|Malware|Vulnerability|Secret scan) \//i.test(job.name);
    if (!build && !scan) continue;
    const record = { id: job.id, name: filtered(job.name), attempt: job.run_attempt,
      status: job.status, conclusion: job.conclusion, started: job.started_at, finished: job.completed_at };
    results.push(record);
    if (/^Secret scan /i.test(job.name)) continue;
    record.steps = Array.isArray(job.steps) && job.steps.every(step => typeof step?.name === "string")
      ? job.steps.map(step => ({ name: filtered(step.name), conclusion: step.conclusion }))
      : { status: "unavailable" };
    if (job.status !== "completed" || job.conclusion === "skipped") continue;
    const details = {};
    const check = await optional(async () => (await github.rest.checks.get({ ...target, check_run_id: job.id })).data);
    if (check?.id === job.id && check.head_sha === run.head_sha && check.app?.slug === "github-actions") {
      details.summary = typeof check.output?.summary === "string" ? filtered(check.output.summary).slice(0, 12000) : "";
      if (check.output?.annotations_count) {
        details.annotations = await optional(async () => (await github.paginate(
          github.rest.checks.listAnnotations, { ...target, check_run_id: job.id, per_page: 100 }))
          .slice(0, 100).map(a => ({ path: filtered(a.path), line: a.start_line, message: filtered(a.message).slice(0, 2000) })));
      }
    } else {
      details.summary = check?.status || "unverified";
    }
    details.log = await optional(async () => {
      const bytes = await read("jobs/" + job.id + "/logs", 4 * 1024 * 1024);
      const text = filtered(bytes.toString("utf8"));
      return { tail: text.slice(-96000), truncated: text.length > 96000 };
    });
    record.file = "evidence/job-" + job.id + ".json";
    fs.writeFileSync(record.file, JSON.stringify(details, null, 2), { flag: "wx" });
  }
  return results;
}

async function runEvidence(github, target, pr, env) {
  let remaining = 64 * 1024 * 1024;
  let requests = 80;
  const read = async (path, limit) => {
    if (--requests < 0 || remaining <= 0) throw new Error("budget exhausted");
    const bytes = await download(pr.name + "/actions/" + path, env.READ_TOKEN, Math.min(remaining, limit));
    remaining -= bytes.length;
    return bytes;
  };
  const list = await optional(() => github.paginate(github.rest.actions.listWorkflowRunsForRepo,
    { ...target, head_sha: pr.head, per_page: 100 }));
  if (!Array.isArray(list)) return list;
  const runs = [];
  const currentRun = Number(env.GITHUB_RUN_ID);
  // Give the active CI run the first use of the download budget.
  list.sort((a, b) => Number(b?.id === currentRun) - Number(a?.id === currentRun));
  for (const run of list) {
    if (run?.head_sha !== pr.head || run.head_repository?.id !== pr.id || run.repository?.id !== pr.id ||
        run.head_repository.full_name !== pr.name || !Number.isSafeInteger(run.id) ||
        !Number.isSafeInteger(run.run_attempt) || run.run_attempt < 1) continue;
    const record = { run: run.id, workflow: run.path, event: run.event, latestAttempt: run.run_attempt,
      status: run.status, conclusion: run.conclusion };
    runs.push(record);
    const ci = run.path === ".github/workflows/ci-orchestrator.yml" && run.event === "pull_request";
    const release = run.path === ".github/workflows/cd-deploy.yml";
    record.artifacts = await optional(async () => {
      const artifacts = await github.paginate(github.rest.actions.listWorkflowRunArtifacts,
        { ...target, run_id: run.id, per_page: 100 });
      const files = [];
      for (const item of artifacts) {
        // GitHub identifies the run on an artifact, but does not identify its attempt on retries.
        const attempt = run.run_attempt === 1 ? 1 : null;
        const content = (ci && run.id === currentRun) || release
          ? await optional(() => inspectArtifact(item, run, read)) : { status: "inventory only" };
        files.push({ id: item.id, name: filtered(item.name), size: item.size_in_bytes, digest: item.digest,
          created: item.created_at, expired: item.expired, attempt, ...content });
      }
      return files;
    });
    if (ci && run.id === currentRun) record.jobs = await jobEvidence(github, target, run, read);
  }
  return runs;
}

async function collect(github, target, pr, env) {
  fs.mkdirSync("evidence");
  return {
    runs: await runEvidence(github, target, pr, env),
    repository: await repositoryContext(github, target, pr, env),
    diagnostics: diagnostics(env.DIAGNOSTICS, pr),
  };
}

async function dependencyEvidence(client, env) {
  const evidence = {};
  if (env.METADATA_STATUS === "failure") {
    evidence.majorUpgrade = { status: "unavailable" };
  } else if (env.UPGRADE) {
    evidence.majorUpgrade = await optional(() => readUpstreamMajorUpgradeEvidence(client, env.UPGRADE));
  }
  if (client.context.repo.repo !== "infrastructure") {
    evidence.autoMerge = await optional(() => getAutoMergeEvidence(client));
  }
  return evidence;
}

// Gitleaks matches, snippets and messages never enter the reviewer workspace.
function secretLocations(report) {
  try {
    const { count, locations, status } = JSON.parse(report);
    if (!["complete", "partial"].includes(status) || !Number.isSafeInteger(count) ||
        !Array.isArray(locations) || locations.length > 100 || count < locations.length ||
        (status === "complete" && count !== locations.length)) throw new Error();
    return { status, count, locations: locations.map(({ rule, path, line }) => {
      if (typeof rule !== "string" || !/^[\w.-]{1,80}$/.test(rule) || typeof path !== "string" ||
          !/^[\w./ @+-]{1,256}$/.test(path) || !Number.isSafeInteger(line) || line < 1) throw new Error();
      return { rule, path: filtered(path), line };
    }) };
  } catch {
    return { status: "unavailable" };
  }
}

async function securityEvidence(client, gates, env) {
  const inputs = Object.fromEntries(Object.entries(gates).map(([key, value]) => [key.toUpperCase(), value]));
  const name = client.context.payload.pull_request.head.repo.full_name;
  const [scan, codeql, dependabot] = await Promise.all([
    optional(() => getSecurityEvidence(client, { ...inputs, GITHUB_WORKSPACE: env.GITHUB_WORKSPACE })),
    repositoryEvidence(name, env.READ_TOKEN, "codeql"),
    repositoryEvidence(name, env.READ_TOKEN, "dependabot"),
  ]);
  const { security_checks = [], security_annotations = [], gate_reports = {}, ...results } = scan;
  const details = {
    checks: security_checks.map(({ id, name, status, conclusion, output }) => ({ id, name, status, conclusion, output })),
    annotations: security_annotations.map(({ check, path, start_line, end_line, annotation_level, title, message, collection_error }) =>
      ({ check, path, start_line, end_line, annotation_level, title, message, unavailable: !!collection_error })),
    open_alerts: { codeql, dependabot },
  };
  const file = "evidence/security.json";
  fs.writeFileSync(file, JSON.stringify(cleanEvidence(details)), { flag: "wx" });
  return { ...cleanEvidence(results), file, secret_scan: secretLocations(gates.secret_scan_report),
    reports: Object.fromEntries(Object.entries(gate_reports).map(([key, value]) => [key, filtered(value)])) };
}

module.exports = { collect, diagnostics, dependencyEvidence, securityEvidence, secretLocations };
