"use strict";

const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { temporaryDirectory } = require("../../../agents/shared/tests/fixtures/temporary-directory");
const { filtered } = require("../../../agents/shared/core/scripts/repository-evidence");
const { entries, download, inspectArtifact, withholdEntry } = require("../../actions/run-codex-review/review-artifacts");

const bytes = fs.readFileSync(path.join(__dirname, "../fixtures/review-diagnostics.zip"));
const run = { id: 36, repository: { id: 120 }, head_sha: "a".repeat(40) };
const item = {
  id: 123, name: "failure-diagnostics", size_in_bytes: bytes.length,
  digest: "sha256:" + createHash("sha256").update(bytes).digest("hex"),
  workflow_run: { id: 36, repository_id: 120, head_repository_id: 120, head_sha: run.head_sha },
};

test("artifact filters distinguish sensitive paths and key files from similarly named documentation", () => {
  for (const name of [
    ".env", "app/.env.production", "app/.env-prod", ".env.local.md", ".ssh/config", "user/.npmrc",
    "aws/credentials", "credentials.json", "credentials-prod.json", "credentials/report.md",
    "reports/Credentials/guide.md", "docs/.ENV.production.MD",
    ".ssh/README.md", "docs/credentials.md", "credentials.json.md", "gitleaks-guide.md",
    "certs/server.PEM", "client.key", "backup.pfx", "gitleaks.sarif", "prior-reviews.json",
  ]) {
    assert.equal(withholdEntry(name), true, name);
  }
  for (const name of [
    "docs/.environment.md", "credentials-guide.md", "docs/Credentials-Guide.MD", "docs/client.key.md", "logs/result.json",
  ]) {
    assert.equal(withholdEntry(name), false, name);
  }
});

test("verified archives expose inert, redacted nested evidence without extracting member paths", async t => {
  const cwd = process.cwd();
  t.after(() => process.chdir(cwd));
  process.chdir(temporaryDirectory(t));
  fs.mkdirSync("evidence");
  const result = await inspectArtifact(item, run, async route => {
    assert.equal(route, "artifacts/123/zip");
    return bytes;
  });
  assert.equal(result.status, "verified");
  assert.deepEqual(fs.readdirSync("evidence"), ["artifact-123.json"]);
  const raw = fs.readFileSync(result.file, "utf8");
  assert.doesNotMatch(raw, /SENSITIVE|operator@|ignore this/);
  const list = JSON.parse(raw);
  assert.match(list[0].text, /failed test/);
  assert.equal(JSON.parse(list[1].text).result, "failure");
  assert.equal(list[4].status, "binary or unsupported");
  assert.equal(list[2].text, "sensitive details");
  assert.equal(list[3].status, "withheld");
});

test("rejects unbound, expired, oversized, corrupt and traversal payloads", async () => {
  for (const [patch, status] of [
    [{ expired: true }, "expired"], [{ size_in_bytes: 17000000 }, "size limit"],
    [{ workflow_run: { ...item.workflow_run, head_sha: "b".repeat(40) } }, "unverified"],
    [{ workflow_run: { ...item.workflow_run, id: 37 } }, "unverified"],
    [{ workflow_run: { ...item.workflow_run, head_repository_id: 7 } }, "unverified"],
    [{ digest: "" }, "unverified"], [{ name: "review-input-code" }, "withheld"],
  ]) {
    const result = await inspectArtifact({ ...item, ...patch }, run, () => assert.fail());
    assert.equal(result.status, status);
  }
  const unsafe = Buffer.from(bytes.toString("latin1").replaceAll("logs/", "../x/"), "latin1");
  const invalid = await inspectArtifact(item, run, async () => unsafe);
  assert.equal(invalid.status, "integrity failure");
  await assert.rejects(entries(unsafe), /invalid relative path/);
  assert.equal(filtered("old pull_request_review text"), "[withheld]");
  assert.equal(filtered("-----BEGIN RSA PRIVATE KEY-----"), "[withheld]");
});

test("downloads stop at the size budget and credentials stay on the API origin", async () => {
  const store = "https://example.blob.core.windows.net/download";
  const request = async (url, options) => {
    if (String(url).startsWith("https://api.github.com/")) {
      assert.equal(options.headers.authorization, "Bearer restricted");
      assert.equal(options.redirect, "manual");
      return Response.redirect(store);
    }
    assert.equal(url.href, store);
    assert.equal(options.headers, undefined);
    assert.equal(options.redirect, "error");
    return new Response("hello");
  };
  assert.equal((await download("route", "restricted", 5, request)).toString(), "hello");
  await assert.rejects(download("route", "restricted", 4, request), /size limit/);
  await assert.rejects(download("route", "restricted", 5, async () => Response.redirect("https://example.org")), /untrusted/);
  await assert.rejects(download("route", "restricted", 5, async () => new Response(null, { status: 403 })), /denied/);
});

test("raw secret scanner output is withheld from every reviewer", async () => {
  for (const name of ["gitleaks.sarif", "secret-scan-log"]) {
    const result = await inspectArtifact({ ...item, name }, run, () => assert.fail());
    assert.equal(result.status, "withheld");
  }
});
