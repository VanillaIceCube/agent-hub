"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { collectSupplement, verifyArtifact, reference, diagnostic } = require("../../scripts/review-resources");

test("archive digest, expiry, attempt and workflow bind an approved artifact", () => {
  const data = Buffer.from("artifact");
  const item = { id: 5, name: "lint", size_in_bytes: data.length, digest: "sha256:" + createHash("sha256").update(data).digest("hex") };
  const target = { head: "head", run: 3, attempt: 1, workflow: "revision" };
  const grant = { ...item, ...target, job: 9 };
  verifyArtifact(item, grant, target, data);
  for (const change of [{ expired: true }, { digest: "fake" }, { id: 6 }]) {
    assert.throws(() => verifyArtifact({ ...item, ...change }, grant, target, data));
  }
  assert.throws(() => verifyArtifact(item, grant, { ...target, attempt: 2 }, data));
});

test("diagnostics admit scoped, fresh facts only", async () => {
  const grant = { service: "api", environment: "prod", head: "abc", operation: "container", windowMinutes: 5 };
  const now = Date.now();
  const record = { ...grant, observedAt: new Date(now).toISOString(), expires: new Date(now + 60000).toISOString(), facts: { restarts: 2 } };
  assert.equal(diagnostic(record, grant, now).facts.restarts, 2);
  assert.throws(() => diagnostic(record, grant, now + 60000));
  assert.throws(() => diagnostic({ ...record, facts: { logs: "private" } }, grant, now));
  assert.throws(() => diagnostic({ ...record, service: "other" }, grant, now));
  await assert.rejects(reference({ url: "https://example.org/1", version: "1" }));
});

test("only an explicitly listed role can read an unambiguous resource", async () => {
  const grant = { key: "context", kind: "issue", number: 7, roles: ["code"] };
  const reads = [];
  const github = { rest: { issues: { get: async request => {
    reads.push(request.issue_number);
    return { data: { title: "Known issue", body: "Body" } };
  } } } };
  const collect = grants => collectSupplement({ github, context: { repo: {} }, role: "code",
    env: { RESOURCES: JSON.stringify(grants) } });
  assert.deepEqual(await collect([{ ...grant, roles: "not-code" }, { ...grant, roles: ["security"] }]), {});
  assert.deepEqual(reads, []);
  assert.equal((await collect([grant]))["issue/context"].title, "Known issue");
  assert.deepEqual(reads, [7]);
  await assert.rejects(collect([grant, { ...grant, number: 8 }]), /Duplicate resource/);
});
