"use strict";

// This file runs inside the offline container. Only the parent on the runner holds credentials.
const { execFileSync, spawn } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs");
const http = require("node:http");
const { createInterface } = require("node:readline");

function configuration(url) {
  const allowed = ["read", "glob", "grep", "edit", "write", "patch", "shell", "jv_*"];
  return {
    providers: { openai: { settings: { baseURL: url + "/v1" } } },
    permissions: [
      { action: "*", resource: "*", effect: "deny" },
      ...allowed.map(action => ({ action, resource: "*", effect: "allow" })),
    ],
    mcp: { servers: { jv: { type: "remote", codemode: false, url: url + "/mcp" } } },
  };
}

function unpack() {
  for (const [revision, folder] of [["head", "repo"], ["base", "base"]]) {
    fs.mkdirSync(folder);
    execFileSync("tar", ["xf", "/inputs/" + revision + ".tar", "-C", folder]);
  }
  if (!fs.statSync("/inputs/modules.tar").size) return;
  const folder = fs.readFileSync("/inputs/package-path", "utf8");
  for (const root of ["repo", "base"]) {
    const destination = root + "/" + folder;
    if (!fs.existsSync(destination) || !fs.lstatSync(destination).isDirectory()) continue;
    if (!fs.existsSync(destination + "/node_modules")) {
      execFileSync("tar", ["xf", "/inputs/modules.tar", "-C", destination]);
    }
  }
}

async function session() {
  const input = createInterface({ input: process.stdin });
  const [first] = await once(input, "line");
  const { role, settings, instructions } = JSON.parse(first);
  unpack();

  // OpenCode expects HTTP. Pass its two local endpoints through stdin/stdout without a network interface.
  let serial = 0;
  const pending = new Map();
  input.on("line", line => {
    const { id, status, type, content } = JSON.parse(line);
    const response = pending.get(id);
    pending.delete(id);
    response.writeHead(status, { "content-type": type || "application/json" });
    response.end(content);
  });
  const server = http.createServer(async (request, response) => {
    if (request.method !== "POST" || !["/v1/responses", "/mcp"].includes(request.url)) {
      return response.writeHead(405).end();
    }
    let body = "";
    request.setEncoding("utf8");
    for await (const chunk of request) {
      body += chunk;
      if (body.length > 8_000_000) return response.writeHead(413).end();
    }
    const id = ++serial;
    pending.set(id, response);
    process.stdout.write(JSON.stringify({ id, route: request.url, body }) + "\n");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  fs.writeFileSync("opencode.json", JSON.stringify(configuration("http://127.0.0.1:" + server.address().port)));
  const model = "openai/" + settings.model + "#" + settings.reasoning.effort;
  const child = spawn("/inputs/opencode", ["--standalone", "run", "--format", "json", "--title", role, "--model", model], {
    env: {
      PATH: process.env.PATH, HOME: process.cwd(), CI: "true", NPM_CONFIG_OFFLINE: "true",
      OPENAI_API_KEY: "local-only", OPENCODE_DISABLE_AUTOUPDATE: "1", OPENCODE_DISABLE_MODELS_FETCH: "1",
      OPENCODE_DISABLE_DEFAULT_PLUGINS: "1", OPENCODE_DISABLE_CLAUDE_CODE: "1", OPENCODE_DISABLE_EXTERNAL_SKILLS: "1",
      OPENCODE_DISABLE_LSP_DOWNLOAD: "1", OPENCODE_DISABLE_SHARE: "1",
    },
    stdio: ["pipe", "pipe", "ignore"],
  });
  child.stdin.end(instructions);
  createInterface({ input: child.stdout }).on("line", line => {
    const event = JSON.parse(line);
    if (event.type === "error" || event.type === "retry") child.kill();
  });
  const [code] = await once(child, "close");
  server.closeAllConnections();
  server.close();
  input.close();
  process.stdin.unref();
  if (code !== 0) throw new Error("OpenCode failed");
}

if (require.main === module) session().catch(() => process.exit(1));

module.exports = { configuration };
