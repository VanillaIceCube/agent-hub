"use strict";

const { createHash } = require("node:crypto");
const fs = require("node:fs");
const { filtered, discussion } = require("../../../agents/shared/core/scripts/repository-evidence");
const { fromBufferPromise } = require("yauzl");

const archiveLimit = 16 * 1024 * 1024;
const entryLimit = 2 * 1024 * 1024;
const secretScan = /(?:gitleaks|secret[-_. ]?scan)/i;
const sensitiveName = /^(?:\.env|\.ssh|\.npmrc|credentials)/i;

function withholdEntry(name) {
  if (secretScan.test(name) || discussion.test(name)) return true;
  if (/\.(?:pem|key|pfx)$/i.test(name)) return true;

  const parts = name.split("/");
  const file = parts.pop();
  if (parts.some(part => sensitiveName.test(part))) return true;
  if (!sensitiveName.test(file)) return false;

  // A guide can share a prefix with a secret. Keep dot variants such as .env.local.md private.
  const suffix = file.replace(sensitiveName, "");
  return suffix.startsWith(".") || !file.toLowerCase().endsWith(".md");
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

async function entries(bytes, nested = false) {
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
      if (withholdEntry(name)) {
        item.status = "withheld";
      } else if (entry.uncompressedSize > Math.min(remaining, entryLimit)) {
        item.status = "size limit";
      } else if (!nested && /trace[^/]*\.zip$/i.test(name) && remaining >= entryLimit) {
        remaining -= entryLimit;
        item.trace = await entries(await bounded(await zip.openReadStreamPromise(entry), entryLimit), true);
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

async function inspectArtifact(item, run, read) {
  if (item.expired) return { status: "expired" };
  const source = item.workflow_run;
  if (!Number.isSafeInteger(item.id) || source?.id !== run.id || source.head_sha !== run.head_sha ||
      source.repository_id !== run.repository.id || source.head_repository_id !== run.repository.id ||
      !/^sha256:[a-f0-9]{64}$/.test(item.digest)) return { status: "unverified" };
  if (secretScan.test(item.name) || discussion.test(item.name) || /^(?:call-\d+-|aic-|agent-|review-|gh-aw-)/i.test(item.name)) return { status: "withheld" };
  if (item.size_in_bytes > archiveLimit) return { status: "size limit" };
  const bytes = await read("artifacts/" + item.id + "/zip", archiveLimit);
  if (bytes.length !== item.size_in_bytes || item.digest !== "sha256:" + createHash("sha256").update(bytes).digest("hex")) {
    return { status: "integrity failure" };
  }
  const contents = await entries(bytes);
  // Member names are never interpreted as paths. Only the numeric GitHub ID names an output.
  const file = "evidence/artifact-" + item.id + ".json";
  fs.writeFileSync(file, JSON.stringify(contents, null, 2), { flag: "wx" });
  return { status: "verified", file };
}

module.exports = { download, inspectArtifact, entries, withholdEntry };
