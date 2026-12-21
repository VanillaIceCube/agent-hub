"use strict";

const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { clip } = require("../../agents/shared/core/scripts/text");
const { owner, repositoryIds } = require("../../agents/shared/core/scripts/judeverse");

const publicHosts = new Set(["registry.npmjs.org", "pypi.org", "docs.github.com", "developers.openai.com",
  "nodejs.org", "docs.djangoproject.com", "react.dev", "developer.mozilla.org", "api.github.com", "context7.com"]);
const diagnostics = {
  container: ["imageMatches", "restarts", "ready"], ingress: ["redirectLayer", "upstreamStatus"],
  storage: ["pendingMigrations", "backupAgeMinutes"], cloudflare: ["blocked", "errors"],
  digitalocean: ["cpuPercent", "memoryPercent"], mail: ["sent", "bounces"],
  mcp: ["syntheticPassed"], oauth: ["discoveryPassed"], costs: ["runnerMinutes", "microUSD"],
};

function diagnostic(record, expected, now = Date.now()) {
  const keys = diagnostics[expected.operation];
  const at = Date.parse(record.observedAt);
  const expires = Date.parse(record.expires);
  if (!Array.isArray(keys) || !["operation", "service", "environment", "head", "windowMinutes"].every(k =>
    expected[k] && expected[k] === record[k]) || !(at <= now && now < expires && expires - at <= 3600000) ||
    !Number.isInteger(record.windowMinutes) || record.windowMinutes < 1 || record.windowMinutes > 60 ||
    !Object.keys(record.facts).length || !Object.entries(record.facts).every(([key, value]) => keys.includes(key) &&
      (typeof value === "boolean" || (Number.isFinite(value) && value >= 0) ||
        (key === "redirectLayer" && ["cloudflare", "nginx", "none"].includes(value))))) throw new Error("Invalid diagnostic");
  const { operation, service, environment, windowMinutes, head, observedAt, facts } = record;
  return { operation, service, environment, head, windowMinutes, observedAt, facts };
}

function verifyArtifact(item, grant, target, archive) {
  if (!item || item.expired || item.id !== grant.id || item.name !== grant.name ||
      grant.workflow !== target.workflow || grant.run !== target.run || grant.attempt !== target.attempt ||
      grant.head !== target.head || !Number.isSafeInteger(grant.job) || archive.length !== item.size_in_bytes ||
      archive.length > 2000000 || item.digest !== grant.digest ||
      "sha256:" + createHash("sha256").update(archive).digest("hex") !== item.digest) throw new Error("Unverified artifact");
}

async function artifact({ github, context, snapshot, env }, grant) {
  const item = snapshot.artifacts.find(a => a.id === grant.id);
  const producer = snapshot.checks.find(j => j.id === grant.job && j.name === grant.producer);
  if (!item || item.expired || item.size_in_bytes > 2000000 || !producer || producer.status !== "completed" ||
      !/^[a-zA-Z0-9_][a-zA-Z0-9._-]*\.(json|txt|log)$/.test(grant.entry)) throw new Error("Invalid artifact grant");
  const { data } = await github.rest.actions.downloadArtifact({ ...context.repo, artifact_id: item.id, archive_format: "zip" });
  const bytes = Buffer.from(data);
  verifyArtifact(item, grant, snapshot.target, bytes);
  const file = path.join(env.RUNNER_TEMP, "evidence-" + item.id + ".zip");
  fs.writeFileSync(file, bytes, { flag: "wx" });
  const unzip = flag => execFileSync("unzip", [flag, file, grant.entry], {
    encoding: "utf8", timeout: 3000, maxBuffer: 64000, stdio: ["ignore", "pipe", "pipe"],
  });
  if (unzip("-Z1").trim() !== grant.entry) throw new Error("Ambiguous archive");
  const text = unzip("-p");
  const value = grant.operation ? diagnostic(JSON.parse(text), { ...grant, head: snapshot.target.head }) : clip(text, 12000);
  return { artifact: item.id, digest: item.digest, job: producer.html_url, value };
}

async function reference(grant) {
  // Only operator-curated, version-specific public URLs. Never interpolate source or model strings.
  const url = new URL(grant.url);
  if (url.protocol !== "https:" || !publicHosts.has(url.hostname) || url.username || url.password ||
      url.port || url.hash || !grant.version || !decodeURIComponent(url.href).includes(grant.version)) {
    throw new Error("Unapproved reference");
  }
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error("Reference unavailable");
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    if ((size += chunk.length) > 1000000) throw new Error("Reference too large");
    chunks.push(chunk);
  }
  return { url: url.href, version: grant.version, excerpt: clip(Buffer.concat(chunks).toString("utf8"), 12000) };
}

async function collectSupplement(opts) {
  const { github, snapshot, role, env, context } = opts;
  const resources = {};
  const grants = JSON.parse(env.RESOURCES || "[]");
  if (!Array.isArray(grants) || grants.length > 10) throw new Error("Invalid resource policy");
  for (const g of grants) {
    if (!Array.isArray(g?.roles) || !g.roles.includes(role)) continue;
    if (typeof g.key !== "string" || !/^[a-z0-9-]{1,50}$/.test(g.key)) continue;
    const key = g.kind + "/" + g.key;
    if (Object.hasOwn(resources, key)) throw new Error("Duplicate resource grant " + key);
    try {
      if (g.kind === "reference") resources[key] = await reference(g);
      else if (g.kind === "artifact") resources[key] = await artifact(opts, g);
      else if (g.kind === "sibling") {
        if (!Object.hasOwn(repositoryIds, g.repo) || !/^[0-9a-f]{40}$/.test(g.sha) ||
            !/^[\w./-]+$/.test(g.path) || g.path.includes("..")) throw new Error("Invalid sibling");
        const repo = { owner, repo: g.repo };
        const info = (await github.rest.repos.get(repo)).data;
        if (info.id !== repositoryIds[g.repo] || info.private !== false) throw new Error("Invalid repository");
        const entry = (await github.rest.repos.getContent({ ...repo, path: g.path, ref: g.sha })).data;
        if (entry.type !== "file" || entry.size > 32000 || entry.encoding !== "base64") throw new Error("Invalid file");
        resources[key] = { repo: g.repo, revision: g.sha, path: g.path, source: clip(Buffer.from(entry.content, "base64"), 32000) };
      } else if (g.kind === "issue" && Number.isSafeInteger(g.number)) {
        const issue = (await github.rest.issues.get({ ...context.repo, issue_number: g.number })).data;
        resources[key] = { url: issue.html_url, title: issue.title, body: clip(issue.body, 8000), state: issue.state };
      } else if (g.kind === "annotations") {
        const job = snapshot.checks.find(j => j.name === g.job);
        if (!job || (role !== "security" && /security|codeql|secret/i.test(job.name))) throw new Error("Restricted job");
        const id = Number(job.check_run_url.split("/").pop());
        const check = (await github.rest.checks.get({ ...context.repo, check_run_id: id })).data;
        if (check.app?.slug !== "github-actions" || check.head_sha !== snapshot.target.head ||
            check.details_url !== job.html_url) throw new Error("Mismatched check");
        const annotations = await github.rest.checks.listAnnotations({ ...context.repo, check_run_id: id, per_page: 10 });
        resources[key] = annotations.data.map(item => ({ path: item.path, line: item.start_line, message: clip(item.message, 600) }));
      } else throw new Error("Unknown resource");
    } catch {
      resources[key] = { unavailable: true };
    }
  }
  return resources;
}

module.exports = { collectSupplement, verifyArtifact, diagnostic, reference };
