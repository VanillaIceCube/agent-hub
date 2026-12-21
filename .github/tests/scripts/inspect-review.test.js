"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const YAML = require("yaml");
const { temporaryDirectory } = require("../../../agents/shared/tests/fixtures/temporary-directory");
const { inspect, handle } = require("../../scripts/inspect-review");

function setup(t) {
  const root = temporaryDirectory(t);
  const dir = path.join(root, "evidence");
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, "diff.txt"), "A1: " + "x".repeat(12000));
  const target = { base: "a".repeat(40), head: "b".repeat(40) };
  const save = (role = "code", deadline = Date.now() + 60000) => fs.writeFileSync(path.join(dir, "snapshot.json"), JSON.stringify({
    target, role, deadline, resources: { gates: {} }, checks: [], artifacts: [],
    discussion: [{ key: "inline-42", body: "private to this selected item" }],
  }));
  save();
  return { root, target, save };
}

test("the shared gh-aw import exposes one evidence reader and cannot trigger a run", () => {
  const markdown = fs.readFileSync(path.join(__dirname, "../../../agents/shared/review/review-tools.md"), "utf8");
  const config = YAML.parse(markdown.split(/^---\s*$/m)[1]);
  assert.equal(config.on, undefined);
  assert.equal(config.engine, undefined);
  assert.equal(config.permissions, undefined);
  assert.deepEqual(Object.keys(config["mcp-scripts"]), ["inspect-review", "submit-review"]);
  const tool = config["mcp-scripts"]["inspect-review"];
  assert.equal(tool.run.trim(), 'cd "$GITHUB_WORKSPACE"\nnode .github/scripts/inspect-review.js');
  assert.deepEqual(config.tools, { "web-search": null, github: false, bash: false, "cli-proxy": false });
  const { "threat-detection": detector, ...writes } = config["safe-outputs"];
  assert.deepEqual(detector, { "continue-on-error": false });
  assert.ok(Object.values(writes).every(option => option === false));
});

test("search and numbered reads include unchanged code at the requested Git revision", t => {
  const { root, target, save } = setup(t);
  const subject = path.join(root, "subject");
  const git = (args, input) => execFileSync("git", args, { cwd: subject, input, encoding: "utf8" }).trim();
  fs.mkdirSync(subject);
  git(["init", "--bare", "--quiet"]);
  for (const revision of ["base", "head"]) {
    const theme = git(["hash-object", "-w", "--stdin"], "button\nminHeight: 44");
    const js = git(["hash-object", "-w", "--stdin"], revision);
    target[revision] = git(["mktree"], "100644 blob " + theme + "\ttheme.js\n100644 blob " + js + "\tapp.js\n");
  }
  save();
  assert.match(inspect(root, { kind: "search", selector: "minHeight" }).data, /theme.js:2:minHeight: 44/);
  assert.equal(inspect(root, { kind: "file", selector: "theme.js" }).data, "1 button\n2 minHeight: 44");
  assert.equal(handle(root, { INPUT_KIND: "file", INPUT_SELECTOR: "theme.js", INPUT_START_LINE: "2" }).data, "2 minHeight: 44");
  assert.throws(() => inspect(root, { kind: "file", selector: "theme.js", startLine: 3 }), /outside/);
  assert.equal(inspect(root, { kind: "file", selector: "app.js", revision: "base" }).data, "1 base");
  assert.equal(inspect(root, { kind: "file", selector: "app.js" }).data, "1 head");
  assert.equal(inspect(root, { kind: "search", selector: "--help" }).data, "");
});

test("bounded evidence with a separate discussion index and a shared per-run call limit", t => {
  const { root } = setup(t);
  const request = { INPUT_KIND: "index" };
  const index = handle(root, request);
  assert.match(index.instructions, /Obi-Wan Code-nobi/);
  assert.doesNotMatch(index.data, /private to/);
  assert.match(handle(root, { INPUT_KIND: "discussion", INPUT_SELECTOR: "inline-42" }).data, /private to/);
  assert.equal(handle(root, { INPUT_KIND: "diff", INPUT_PAGE: "2" }).data, "xxxx");
  for (let n = 4; n <= 30; n++) assert.equal(handle(root, request).remaining, 30 - n);
  assert.throws(() => handle(root, request), /exhausted/);
});

test("unknown operations, traversal, arbitrary refs, missing comments and invalid pages are refused", t => {
  const { root } = setup(t);
  for (const args of [
    { kind: "shell" }, { kind: "file", selector: "../.git/config" }, { kind: "file", selector: "/etc/passwd" },
    { kind: "file", selector: "head:foo" }, { kind: "file", selector: "x", revision: "main" },
    { kind: "discussion", selector: "inline-999" }, { kind: "diff", page: -1 }, { kind: "diff", page: 3 },
  ]) assert.throws(() => inspect(root, args), /Unknown|relative|Invalid|outside/);
});

test("only a current evidence index supplies its registered reviewer instructions", t => {
  const { root, save } = setup(t);
  for (const [role, name] of [["code", "Obi-Wan"], ["security", "RoboCop"], ["build", "Lint Eastwood"]]) {
    save(role);
    const { instructions: prompt, data } = inspect(root, { kind: "index" });
    assert.deepEqual(JSON.parse(data).available, ["gates"]);
    assert.ok(prompt.startsWith("You are " + name));
    assert.match(prompt, /incomplete/);
    assert.match(prompt, /APPROVE/);
  }
  save("security-alerts.json");
  assert.throws(() => inspect(root, { kind: "index" }), /PR reviewer/);
  save("code", 1);
  assert.throws(() => handle(root, { INPUT_KIND: "index" }), /expired/);
});

test("review, consultation and triage share the same provider-hosted research policy", () => {
  let domains;
  for (const kind of ["review", "triage"]) {
    const source = fs.readFileSync(path.join(__dirname, "../../../agents/shared", kind, kind + "-tools.md"), "utf8");
    const { network, tools } = YAML.parse(source.split(/^---\s*$/m)[1]);
    assert.deepEqual(network.allowed, []);
    assert.deepEqual(tools, { "web-search": null, github: false, bash: false, "cli-proxy": false });
    const allowed = network["hosted-web"].allowed.toSorted();
    const hosts = new Set(allowed);
    assert.ok(hosts.has("docs.github.com") && hosts.has("nvd.nist.gov"));
    assert.ok(allowed.every(host => /^[a-z0-9.-]+$/.test(host)));
    domains ??= allowed;
    assert.deepEqual(allowed, domains);
    const lock = fs.readFileSync(path.join(__dirname, "../../workflows", "agent-" + kind + ".lock.yml"), "utf8");
    assert.ok(lock.includes('"supports_standalone_web_search":true'));
    assert.ok(lock.replaceAll('\\"', '"').includes('"hostedWeb":{"codex":{"enabled":true,"allowedDomains":' + JSON.stringify(domains)));
    assert.match(lock, /Never send code, logs, issue text/);
  }
});
