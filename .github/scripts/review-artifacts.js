"use strict";

const { reviewerFor } = require("./review-context");

const { createHash } = require("node:crypto");
const fs = require("node:fs");
const { stripVTControlCharacters } = require("node:util");
const { fromBufferPromise } = require("yauzl");

const archiveLimit = 16 * 1024 * 1024;
const entryLimit = 2 * 1024 * 1024;
const discussion = /(?:prior[-_ ]?reviews?|pull_request_review|review[-_ ]?(?:comments|threads|input)|conversation[-_ ]?history|issue_comment|discussion_r\d+|\/pull\/\d+#|\/pulls\/\d+\/(?:reviews|comments))/i;
const secretScan = /(?:gitleaks|secret[-_. ]?scan)/i;
const security = /(?:security|codeql|vulnerab|malware|dependabot|sarif|secret.scan)/i;

function filtered(text) {
  if (discussion.test(text) || /-----BEGIN [A-Z ]*PRIVATE KEY-----/i.test(text)) return "[withheld]";
  return stripVTControlCharacters(text)
    .replace(/(?:github_pat_|gh[opusr]_|sk-|xox[baprs]-)[\w-]{8,}/gi, "[redacted]")
    .replace(/https?:\/\/[^\s"'<>]+[?@][^\s"'<>]*/gi, "[redacted URL]")
    .replace(/(?:bearer|basic)\s+\S+/gi, "[redacted]")
    .replace(/^.*(?:authorization|cookie|password|passwd|token|api[_-]?key|secret|credentials?)["']?\s*[:=].*$/gim, "[redacted]")
    .replace(/[\w.+-]{1,64}@[\w.-]{1,255}\.\w+/g, "[redacted email]")
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "");
}

async function bounded(stream, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > limit) throw new Error("size limit");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

// Never forward the GitHub token to the signed storage URL or emit that URL in diagnostics.
async function download(route, token, limit, request = fetch) {
  const signal = AbortSignal.timeout(15000);
  const response = await request("https://api.github.com/repos/" + route, {
    redirect: "manual", signal, headers: { authorization: "Bearer " + token },
  });
  if ([401, 403].includes(response.status)) throw new Error("denied");
  if ([404, 410].includes(response.status)) throw new Error("missing");
  if (response.status !== 302) throw new Error("unavailable");
  const target = new URL(response.headers.get("location"));
  if (target.protocol !== "https:" || target.username || target.password || target.port ||
      !/\.(blob\.core\.windows\.net|githubusercontent\.com)$/.test(target.hostname)) {
    throw new Error("untrusted download host");
  }
  const file = await request(target, { redirect: "error", signal });
  if (!file.ok) throw new Error("unavailable");
  return bounded(file.body, limit);
}

async function entries(bytes, role, media, nested = false) {
  const zip = await fromBufferPromise(bytes, { strictFileNames: true });
  const result = [];
  let remaining = nested ? entryLimit : 8 * 1024 * 1024;
  const seen = new Set();
  try {
    if (zip.entryCount > 256) throw new Error("size limit");
    for await (const entry of zip.eachEntry()) {
      const name = entry.fileName;
      if (name.endsWith("/")) continue;
      if (seen.has(name) || name.includes("\0") || (entry.externalFileAttributes >>> 28) === 10 ||
          entry.isEncrypted()) throw new Error("unsafe entry");
      seen.add(name);
      const item = { name: filtered(name), size: entry.uncompressedSize };
      result.push(item);
      if (secretScan.test(name) || discussion.test(name) || (!reviewerFor(role).scans && security.test(name)) ||
          /(?:^|\/)(?:\.env|\.ssh|\.npmrc|credentials)|\.(?:pem|key|pfx)$/i.test(name)) {
        item.status = "withheld";
      } else if (entry.uncompressedSize > Math.min(remaining, entryLimit)) {
        item.status = "size limit";
      } else if (!nested && /trace[^/]*\.zip$/i.test(name) && remaining >= entryLimit) {
        remaining -= entryLimit;
        item.trace = await entries(await bounded(await zip.openReadStreamPromise(entry), entryLimit), role, media, true);
      } else if (media && media.length < 6 && /\.(?:png|jpe?g|mp4|webm)$/i.test(name)) {
        const data = await bounded(await zip.openReadStreamPromise(entry), entryLimit);
        remaining -= data.length;
        media.push({ item, data, type: name.split(".").at(-1).toLowerCase() });
      } else if (/\.(?:txt|jsonl?|xml|csv|log|md|ya?ml|sarif|lcov|info|css|html?|js|ts|map|svg|toml|properties|out|diff|patch|trace)$/i.test(name)) {
        const data = await bounded(await zip.openReadStreamPromise(entry), entryLimit);
        remaining -= data.length;
        const text = data.toString("utf8");
        item.text = text.includes("\0") ? "[binary]" : filtered(text);
      } else {
        item.status = "binary or unsupported";
      }
    }
    return result;
  } finally {
    zip.close();
  }
}

async function inspectArtifact(item, run, role, read, sandbox) {
  if (item.expired) return { status: "expired" };
  const source = item.workflow_run;
  if (!Number.isSafeInteger(item.id) || source?.id !== run.id || source.head_sha !== run.head_sha ||
      source.repository_id !== run.repository.id || source.head_repository_id !== run.repository.id ||
      !/^sha256:[a-f0-9]{64}$/.test(item.digest)) return { status: "unverified" };
  if (secretScan.test(item.name) || discussion.test(item.name) || /^(?:call-\d+-|aic-|agent-|review-|gh-aw-)/i.test(item.name) ||
      (!reviewerFor(role).scans && security.test(item.name))) return { status: "withheld" };
  if (item.size_in_bytes > archiveLimit) return { status: "size limit" };
  const bytes = await read("artifacts/" + item.id + "/zip", archiveLimit);
  if (bytes.length !== item.size_in_bytes || item.digest !== "sha256:" + createHash("sha256").update(bytes).digest("hex")) {
    return { status: "integrity failure" };
  }
  const media = sandbox ? [] : undefined;
  const contents = await entries(bytes, role, media);
  for (const [index, { item: member, data, type }] of (media || []).entries()) {
    const base = "media-" + item.id + "-" + index + "-" + type;
    fs.writeFileSync("evidence/" + base + ".bin", data, { flag: "wx" });
    member.previewIfAvailable = "evidence/" + base + ".png";
  }
  // Member names are never interpreted as paths. Only the numeric GitHub ID names an output.
  const file = "evidence/artifact-" + item.id + ".json";
  fs.writeFileSync(file, JSON.stringify(contents, null, 2), { flag: "wx" });
  return { status: "verified", file };
}

module.exports = { filtered, download, inspectArtifact, entries };
