"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { repositoryEvidence } = require("../../core/scripts/repository-evidence");

const repo = "VanillaIceCube/notoli";
test("alert readers select known fields and filter credentials without returning source snippets", async () => {
  const read = async (path, token) => {
    assert.equal(token, "fixture");
    assert.ok(path.startsWith("repos/" + repo + "/"));
    return [{ number: 8, rule: { id: "example", description: "Bearer sensitive" },
      most_recent_instance: { location: { path: "app.js", start_line: 8 }, snippet: "private" },
      security_advisory: { ghsa_id: "GHSA-example", summary: "Fix package", extra: "private" },
      dependency: { package: { name: "sample" } } }];
  };
  const code = await repositoryEvidence(repo, "fixture", "codeql", read);
  const deps = await repositoryEvidence(repo, "fixture", "dependabot", read);
  assert.equal(code.items[0].rule, "example");
  assert.equal(code.items[0].line, 8);
  assert.equal(deps.items[0].advisory, "GHSA-example");
  assert.doesNotMatch(JSON.stringify([code, deps]), /sensitive|private/);
});

test("only fixed repository reads are allowed and denied or truncated results are explicit", async () => {
  await assert.rejects(repositoryEvidence("other/app", "token", "ci", assert.fail), /Unknown/);
  await assert.rejects(repositoryEvidence(repo, "token", "secrets", assert.fail), /Unknown/);
  assert.equal((await repositoryEvidence(repo, "token", "codeql", async () => { throw { status: 403 }; })).status, "denied");
  const many = await repositoryEvidence(repo, "token", "dependabot", async () => Array(101).fill({}));
  assert.equal(many.items.length, 100);
  assert.equal(many.status, "possibly truncated");
});
