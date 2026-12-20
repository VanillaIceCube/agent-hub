"use strict";

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const { clip } = require("../../agents/shared/review/scripts/discussion");

// The digest-approved image supplies offline dependencies and fixed profile launchers.
// Never mount the host checkout, runner home, Docker socket or a writable host path.
const profiles = ["node", "python", "build", "lint", "compose", "nginx", "playwright"];
function dockerArgs({ profile, image, head, root }) {
  if (!profiles.includes(profile) || !/^ghcr\.io\/vanillaicecube\/[a-z0-9-]+@sha256:[a-f0-9]{64}$/.test(image) ||
      !/^[a-f0-9]{40}$/.test(head) || !/^\/[a-zA-Z0-9_./-]+$/.test(root)) throw new Error("Unapproved sandbox");
  return ["run", "--rm", "--network=none", "--read-only", "--user=65534:65534", "--cap-drop=ALL",
    "--security-opt=no-new-privileges", "--pids-limit=256", "--memory=2g", "--cpus=2",
    "--tmpfs=/tmp:rw,nosuid,nodev,size=1073741824", "--env=HOME=/tmp", "--env=CI=true",
    "--mount=type=bind,src=" + root + "/subject,dst=/subject,readonly", "--entrypoint=/bin/sh", image,
    "-ec", 'mkdir /tmp/work && cd /tmp/work && git -c safe.directory=/subject --git-dir=/subject archive "$1" > /tmp/source.tar && tar -xf /tmp/source.tar && exec "/opt/review/$2"',
    "review", head, profile];
}

function run(env, execute = spawnSync) {
  const args = dockerArgs({ root: env.GITHUB_WORKSPACE, head: env.HEAD, image: env.IMAGE, profile: env.PROFILE });
  const result = execute("docker", args, { env: { PATH: env.PATH }, timeout: 150000, maxBuffer: 128000, encoding: "utf8" });
  if (result.error || result.signal || ![0, 1].includes(result.status)) throw new Error("Sandbox unavailable");
  const detail = clip(result.stdout + "\n" + result.stderr, 5000);
  const evidence = { profile: env.PROFILE, head: env.HEAD, passed: result.status === 0, detail };
  return Buffer.from(JSON.stringify(evidence)).toString("base64");
}

if (require.main === module) fs.appendFileSync(process.env.GITHUB_OUTPUT, "evidence=" + run(process.env) + "\n");
module.exports = { dockerArgs, run };
