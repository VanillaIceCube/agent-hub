"use strict";

const { reviewerFor } = require("./review-context");

const fs = require("node:fs");
const { filtered, download, inspectArtifact } = require("./review-artifacts");
const { owner, repositories } = require("../../agents/shared/core/scripts/judeverse");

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
const facts = {
  container: ["imageMatches", "restarts", "ready", "cpuPercent", "memoryPercent"],
  ingress: ["redirectLayer", "upstreamStatus", "tlsValid", "dnsMatches", "cacheHit", "errors"],
  storage: ["pendingMigrations", "backupAgeMinutes", "schemaMatches"],
  mail: ["sent", "bounces"], oauth: ["discoveryPassed"], mcp: ["syntheticPassed"],
  costs: ["runnerMinutes", "microUSD", "tokens"],
};

function diagnostics(value, pr, now = Date.now()) {
  if (!value) return [];
  const records = JSON.parse(value);
  if (!Array.isArray(records) || records.length > 30) throw new Error("Invalid diagnostic list");
  return records.flatMap(({ service, environment, head, operation, observedAt, expires, windowMinutes, values }) => {
    const at = Date.parse(observedAt);
    const until = Date.parse(expires);
    if (service !== pr.name || head !== pr.head || environment !== "production" ||
        !(at <= now && now < until && until - at <= 3600000) ||
        !Number.isInteger(windowMinutes) || windowMinutes < 1 || windowMinutes > 60 ||
        !Object.hasOwn(facts, operation) || !values || !Object.keys(values).length ||
        !Object.entries(values).every(([key, v]) => facts[operation].includes(key) &&
          (typeof v === "boolean" || (Number.isFinite(v) && v >= 0) ||
           (key === "redirectLayer" && ["cloudflare", "nginx", "none"].includes(v))))) return [];
    return [{ service, head, environment, operation, observedAt: new Date(at).toISOString(),
      expires: new Date(until).toISOString(), windowMinutes, values }];
  });
}

async function repositoryEvidence(github, target, pr) {
  const read = (route, select) => optional(async () => select((await github.request("GET /repos/{owner}/{repo}/" + route, target)).data));
  const [rules, protection, permissions, releases, deployments, linked] = await Promise.all([
    read("rules/branches/main", list => list.map(rule => rule.type)),
    read("branches/main/protection", data => ({
      required: data.required_status_checks?.contexts, approvals: data.required_pull_request_reviews?.required_approving_review_count,
    })),
    read("actions/permissions", ({ enabled, allowed_actions, sha_pinning_required }) =>
      ({ enabled, allowed_actions, sha_pinning_required })),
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

async function jobEvidence(github, target, run, role, read) {
  const jobs = await github.paginate(github.rest.actions.listJobsForWorkflowRun,
    { ...target, run_id: run.id, filter: "all", per_page: 100 });
  const results = [];
  for (const job of jobs) {
    if (job.run_id !== run.id || job.head_sha !== run.head_sha || !Number.isSafeInteger(job.id) ||
        !Number.isSafeInteger(job.run_attempt) || job.run_attempt < 1 || job.run_attempt > run.run_attempt) continue;
    const build = /^(?:Tests? \/|Lints? \/|Workflow lint$|Build |Automation tests)/i.test(job.name);
    const scan = /^(?:CodeQL|Malware|Vulnerability|Secret scan) \//i.test(job.name);
    if (!build && !scan) continue;
    const record = { id: job.id, name: filtered(job.name), attempt: job.run_attempt,
      status: job.status, conclusion: job.conclusion, started: job.started_at, finished: job.completed_at };
    results.push(record);
    if (scan && (!reviewerFor(role).scans || job.name.startsWith("Secret scan"))) continue;
    record.steps = job.steps.map(step => ({ name: filtered(step.name), conclusion: step.conclusion }));
    if (job.status !== "completed" || job.conclusion === "skipped") continue;
    const details = {};
    const check = await optional(async () => (await github.rest.checks.get({ ...target, check_run_id: job.id })).data);
    if (check.id === job.id && check.head_sha === run.head_sha && check.app?.slug === "github-actions") {
      details.summary = filtered(check.output?.summary || "").slice(0, 12000);
      if (check.output?.annotations_count) {
        details.annotations = await optional(async () => (await github.paginate(
          github.rest.checks.listAnnotations, { ...target, check_run_id: job.id, per_page: 100 }))
          .slice(0, 100).map(a => ({ path: filtered(a.path), line: a.start_line, message: filtered(a.message).slice(0, 2000) })));
      }
    } else {
      details.summary = check.status || "unverified";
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

async function collect(github, target, pr, env, sandbox) {
  fs.mkdirSync("evidence");
  const role = env.REVIEWER;
  let remaining = 64 * 1024 * 1024;
  let requests = 80;
  const read = async (path, limit) => {
    if (--requests < 0 || remaining <= 0) throw new Error("budget exhausted");
    const bytes = await download(pr.name + "/actions/" + path, env.READ_TOKEN, Math.min(remaining, limit));
    remaining -= bytes.length;
    return bytes;
  };
  const runs = await optional(async () => {
    const list = await github.paginate(github.rest.actions.listWorkflowRunsForRepo,
      { ...target, head_sha: pr.head, per_page: 100 });
    const result = [];
    // Give the active CI run the first use of the download budget.
    list.sort((a, b) => Number(b.id === Number(env.GITHUB_RUN_ID)) - Number(a.id === Number(env.GITHUB_RUN_ID)));
    for (const run of list) {
      if (run.head_sha !== pr.head || run.head_repository?.id !== pr.id || run.repository?.id !== pr.id ||
          run.head_repository.full_name !== pr.name || !Number.isSafeInteger(run.id) ||
          !Number.isSafeInteger(run.run_attempt) || run.run_attempt < 1) continue;
      const record = { run: run.id, workflow: run.path, event: run.event, latestAttempt: run.run_attempt,
        status: run.status, conclusion: run.conclusion };
      result.push(record);
      const ci = run.path === ".github/workflows/ci-orchestrator.yml" && run.event === "pull_request";
      const release = run.path === ".github/workflows/cd-deploy.yml";
      record.artifacts = await optional(async () => {
        const artifacts = await github.paginate(github.rest.actions.listWorkflowRunArtifacts,
          { ...target, run_id: run.id, per_page: 100 });
        const files = [];
        for (const item of artifacts) {
          // GitHub identifies the run on an artifact, but does not identify its attempt on retries.
          const attempt = run.run_attempt === 1 ? 1 : null;
          const content = (ci && run.id === Number(env.GITHUB_RUN_ID)) || release
            ? await optional(() => inspectArtifact(item, run, role, read, sandbox)) : { status: "inventory only" };
          files.push({ id: item.id, name: filtered(item.name), size: item.size_in_bytes, digest: item.digest,
            created: item.created_at, expired: item.expired, attempt, ...content });
        }
        return files;
      });
      if (ci && run.id === Number(env.GITHUB_RUN_ID)) record.jobs = await optional(() => jobEvidence(github, target, run, role, read));
    }
    return result;
  });
  return { runs, repository: await repositoryEvidence(github, target, pr), diagnostics: diagnostics(env.DIAGNOSTICS, pr) };
}

module.exports = { collect, diagnostics };
