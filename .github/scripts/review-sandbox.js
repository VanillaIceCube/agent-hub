"use strict";

const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const { execFileSync, spawn } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");

const tools = path.resolve(__dirname, "../../agents/shared/review/sandbox");
const image = "judeverse-review:local";

function args(profile, workspace) {
  if (!["playwright", "checks"].includes(profile)) throw new Error("Unknown sandbox");
  return ["run", "--rm", "--interactive", "--network=none", "--read-only", "--user=65534:65534",
    "--cap-drop=ALL", "--security-opt=no-new-privileges", "--pids-limit=256", "--memory=2500m",
    "--cpus=2", "--shm-size=256m", "--tmpfs=/tmp:rw,exec,nosuid,nodev,size=1536m",
    "--add-host=backend:127.0.0.1",
    "--mount=type=bind,src=" + path.posix.join(workspace, "subject") + ",dst=/subject,readonly", image, profile];
}

function build(directory, execute = execFileSync) {
  fs.mkdirSync(directory);
  for (const file of ["Dockerfile", "server.js", "server.test.js", "start.sh", "package.json", "package-lock.json"]) {
    fs.copyFileSync(path.join(tools, file), path.join(directory, file));
  }
  const manifests = ["frontend/package.json", "frontend/package-lock.json", ".github/package.json",
    ".github/package-lock.json", "backend/pyproject.toml", "backend/uv.lock"];
  const git = (...params) => execute("git", ["-C", "subject", ...params], { maxBuffer: 8 * 1024 * 1024 });
  const files = git("ls-tree", "-r", "--name-only", "pr-base", "--", ...manifests).toString().split("\n");
  const deps = path.join(directory, "dependencies");
  fs.mkdirSync(deps);
  for (const file of manifests.filter(name => files.includes(name))) {
    fs.mkdirSync(path.dirname(path.join(deps, file)), { recursive: true });
    fs.writeFileSync(path.join(deps, file), git("show", "pr-base:" + file));
  }
  execute("docker", ["build", "-t", image, directory], { stdio: "inherit", timeout: 480000 });
}

// Decode untrusted screenshots and short video samples without mounting any host paths.
function previewMedia(directory, execute = execFileSync) {
  const formats = { jpeg: "jpeg_pipe", jpg: "jpeg_pipe", png: "png_pipe", mp4: "mov", webm: "matroska" };
  let budget = 12;
  for (const name of fs.readdirSync(directory)) {
    const match = /^media-\d+-\d+-(jpeg|jpg|png|mp4|webm)\.bin$/.exec(name);
    if (!match) continue;
    const source = path.join(directory, name);
    try {
      if (--budget < 0) continue;
      const video = ["mp4", "webm"].includes(match[1]);
      const bytes = execute("docker", [
        "run", "--rm", "-i", "--network=none", "--read-only", "--user=65534:65534",
        "--cap-drop=ALL", "--security-opt=no-new-privileges", "--memory=512m", "--cpus=1",
        "--pids-limit=64", "--entrypoint=timeout", image, "8s", "ffmpeg", "-v", "error",
        "-protocol_whitelist", "pipe", "-f", formats[match[1]], "-i", "pipe:0",
        "-vf", video ? "framestep=30,scale=384:-2,tile=3x1" : "scale=min(1280\\,iw):-2",
        "-frames:v", "1", "-pix_fmt", "rgb24", "-f", "image2pipe", "-vcodec", "png", "pipe:1",
      ], { input: fs.readFileSync(source), timeout: 12000, maxBuffer: 4 * 1024 * 1024, stdio: "pipe" });
      if (bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a") {
        fs.writeFileSync(source.replace(/\.bin$/, ".png"), bytes, { flag: "wx" });
      }
    } catch {
      console.warn("Media preview unavailable for " + name);
    } finally {
      fs.unlinkSync(source);
    }
  }
}

// Open the container streams before drop-sudo removes access to Docker. The relay
// accepts one MCP connection, with no way to start another process or change arguments.
function relay(profile, socket) {
  const child = spawn("docker", args(profile, process.cwd()), { stdio: ["pipe", "pipe", "ignore"] });
  const listener = net.createServer(client => {
    listener.close();
    client.pipe(child.stdin);
    child.stdout.pipe(client);
    client.on("error", () => child.kill());
    client.on("close", () => child.kill());
    child.stdin.on("error", () => client.destroy());
  });
  listener.listen(socket);
  child.on("exit", () => process.exit());
  setTimeout(() => child.kill(), 19 * 60 * 1000).unref();
}

async function setup(temp) {
  const app = execFileSync("git", ["-C", "subject", "ls-tree", "--name-only", "pr-head", "frontend"]).length > 0;
  build(path.join(temp, "sandbox-build"));
  previewMedia("evidence");
  const config = path.join(temp, "review-home", "config.toml");
  for (const profile of app ? ["checks", "playwright"] : ["checks"]) {
    const socket = path.join(temp, "review-" + profile + ".sock");
    const child = spawn(process.execPath, [__filename, "relay", profile, socket], {
      detached: true, stdio: "ignore", env: { PATH: process.env.PATH, HOME: process.env.HOME,
        RUNNER_TRACKING_ID: process.env.RUNNER_TRACKING_ID },
    });
    child.unref();
    for (let n = 0; n < 100 && !fs.existsSync(socket); n++) await delay(100);
    if (!fs.existsSync(socket)) throw new Error("Could not start " + profile);
    fs.appendFileSync(config, [
      "", "[mcp_servers." + profile + "]", "command = " + JSON.stringify(process.execPath),
      "args = " + JSON.stringify([__filename, "connect", socket]), "required = true",
      "startup_timeout_sec = 60", "tool_timeout_sec = 150", "",
    ].join("\n"));
  }
}

if (require.main === module) {
  const [, , mode, name, socket] = process.argv;
  if (mode === "relay") relay(name, socket);
  else if (mode === "connect") {
    const stream = net.connect(name);
    process.stdin.pipe(stream);
    stream.pipe(process.stdout);
    stream.on("close", () => process.exit());
  } else setup(process.env.RUNNER_TEMP);
}

module.exports = { args, build, previewMedia };
