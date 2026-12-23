"use strict";

const { execFileSync, spawn } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs");
const path = require("node:path");
const { createInterface } = require("node:readline");
const { randomUUID } = require("node:crypto");
const { owner } = require("./judeverse");

// node:24-bookworm. The installer and offline sessions use the same Node and native modules.
const image = "node:24-bookworm@sha256:94e2ee3f505eff24c7ce2b866a6df9285f9652c42c9beefd1070ec3effc13e1f";
const limits = ["--rm", "--init", "--user=node", "--cap-drop=ALL", "--security-opt=no-new-privileges",
  "--memory=3g", "--cpus=2", "--pids-limit=256"];
const mount = directory => "type=bind,source=" + directory + ",target=/inputs,readonly";

function installOpenCode(directory) {
  const url = "https://github.com/anomalyco/opencode/releases/download/v2.6.7/opencode-linux-x64.tar.gz";
  const sha256 = "528ca8f31e1260ac12e3a1898227637fec5254fd0286f0b56dbe740b8ba87217";
  fs.mkdirSync(directory);
  execFileSync("curl", ["--fail", "--silent", "--show-error", "--location", "--max-time", "90",
    "--proto", "=https", url, "-o", "cli.tar.gz"], { cwd: directory });
  execFileSync("sha256sum", ["--check"], { cwd: directory, input: sha256 + "  cli.tar.gz\n" });
  execFileSync("tar", ["xzf", "cli.tar.gz", "opencode"], { cwd: directory });
  fs.unlinkSync(path.join(directory, "cli.tar.gz"));
}

function fetchObjects(directory, repo, refs, options = []) {
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
  fs.mkdirSync(directory, { recursive: true });
  git("init", "--bare", "--quiet", "--template=", directory);
  git("-C", directory, "-c", "credential.helper=", "-c", "http.followRedirects=false",
    "fetch", "--quiet", "--no-tags", "--no-recurse-submodules", "--no-auto-maintenance",
    ...options, `https://github.com/${owner}/${repo}.git`, ...refs);
  return git("-C", directory, "rev-parse", "FETCH_HEAD");
}

function prepareOpenCodeWorkspace(directory, repo, { head, base }) {
  fs.copyFileSync(path.join(__dirname, "opencode-session.js"), path.join(directory, "opencode-session.js"));
  const git = (...args) => execFileSync("git", ["-C", "subject", ...args], { maxBuffer: 8 * 1024 * 1024 });
  function archive(name, revision) {
    git("-c", "core.autocrlf=false", "archive", "--format=tar", "--output", path.join(directory, name + ".tar"), revision);
  }
  archive("head", head);
  if (!base) return;
  archive("base", base);

  // Only trusted base manifests enter the networked install. Never run a PR's npm config or hooks.
  const packagePath = { "agent-hub": ".", infrastructure: ".github" }[repo] ?? "frontend";
  const manifests = path.join(directory, "manifests");
  fs.mkdirSync(manifests);
  const modules = path.join(directory, "modules.tar");
  const output = fs.openSync(modules, "wx");
  try {
    for (const name of ["package.json", "package-lock.json"]) {
      const file = path.posix.join(packagePath, name);
      if (!git("ls-tree", base, "--", file).length) return;
      fs.writeFileSync(path.join(manifests, name), git("cat-file", "blob", base + ":" + file));
    }
    execFileSync("docker", ["run", ...limits, "--mount", mount(manifests), "--workdir=/home/node", image,
      "sh", "-ec", "cp /inputs/package*.json . && npm ci --ignore-scripts --no-audit --no-fund >&2 && tar cf - node_modules"],
    { stdio: ["ignore", output, "ignore"], timeout: 120000 });
  } catch {
    fs.ftruncateSync(output);
    console.warn("Base npm install unavailable. Reviewers can still inspect the PR and run standalone tests.");
  } finally {
    fs.closeSync(output);
  }
  fs.writeFileSync(path.join(directory, "package-path"), packagePath);
}

async function runOpenCodeContainer({ directory, role, settings, prompt, signal }, handleRequest) {
  const name = "opencode-" + randomUUID();
  const child = spawn("docker", ["run", ...limits, "--name", name, "--network=none", "--read-only",
    "--tmpfs", "/tmp:rw,exec,size=512m", "--tmpfs", "/home/node:rw,exec,uid=1000,gid=1000,size=2304m",
    "--mount", mount(directory), "--workdir=/home/node", "-i", image, "node", "/inputs/opencode-session.js"],
  { stdio: ["pipe", "pipe", "ignore"], windowsHide: true, signal });
  const closed = once(child, "close").catch(error => error);
  child.stdin.on("error", () => {}); // A failed container can close stdin before the exit status arrives.
  const send = message => child.stdin.write(JSON.stringify(message) + "\n");
  const lines = createInterface({ input: child.stdout });
  try {
    send({ role, settings, prompt });
    for await (const line of lines) {
      if (line.length > 12_000_000) throw new Error("Oversized OpenCode request");
      const { id, route, body } = JSON.parse(line);
      const response = await handleRequest(route, body);
      send({ id, status: response.status, type: response.headers.get("content-type"), content: await response.text() });
    }
    const result = await closed;
    if (result instanceof Error) throw result;
    if (result[0] === 2) throw new Error("OpenCode session failed");
    if (result[0] !== 0) throw new Error("OpenCode container failed");
  } finally {
    child.stdin.end();
    if (child.exitCode === null) {
      child.kill();
      try {
        execFileSync("docker", ["rm", "-f", name], { stdio: "ignore", timeout: 10000 });
      } catch {
        // --rm also removes a container that exited during cancellation.
      }
    }
  }
}

module.exports = { fetchObjects, installOpenCode, prepareOpenCodeWorkspace, runOpenCodeContainer };
