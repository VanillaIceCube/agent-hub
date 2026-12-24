"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { openCodeConfig } = require("../../core/scripts/opencode-session");
const { installOpenCode, prepareOpenCodeWorkspace } = require("../../core/scripts/opencode-container");
const { investigate } = require("../../review/scripts/investigate");
const { response, call, message } = require("../fixtures/responses");
const { reviewWorkspace } = require("../fixtures/review-workspace");
const { forReviewer } = require("../fixtures/review");
const obi = require("../../../obi-wan/review/scripts/reviewer");

test("the offline CLI routes both OpenAI and evidence requests to its local relay", () => {
  const url = "http://127.0.0.1:3210";
  const config = openCodeConfig(url);
  assert.equal(config.providers.openai.settings.baseURL, url + "/v1");
  assert.equal(config.mcp.servers.jv.url, url + "/mcp");
  assert.deepEqual(config.permissions[0], { action: "*", resource: "*", effect: "deny" });
  assert.ok(config.permissions.some(rule => rule.action === "shell" && rule.effect === "allow"));
});

const binary = process.env.OPENCODE_TEST_BINARY;
const inActions = process.env.GITHUB_ACTIONS === "true";
test("OpenCode reads trusted evidence and runs offline tests in a disposable copy", { skip: !inActions && !binary }, async t => {
  const index = reviewWorkspace(t, {
    "app.js": "console.log('original head')\n", "opencode.json": "invalid project configuration",
  });
  const directory = path.resolve("inputs");
  if (inActions) {
    installOpenCode(directory);
  } else {
    fs.mkdirSync(directory);
    fs.copyFileSync(binary, path.join(directory, "opencode"));
  }
  prepareOpenCodeWorkspace(directory, "agent-hub", index.pr);
  const command = "test -z \"$GITHUB_TOKEN$GITHUB_OUTPUT\" && test \"$OPENAI_API_KEY\" = local-only && " +
    "test ! -e /var/run/docker.sock && test ! -e /sys/class/net/eth0 && " +
    "echo 'console.log(42)' > repo/app.js && node repo/app.js";
  const steps = [
    call("read_evidence", { file: "evidence.json", section: null, offset: 0 }),
    { ...call("shell", { command }), name: "shell" },
    { ...call("shell", { command: "echo expected-error >&2; exit 1" }, "nonzero"), name: "shell" },
    call("get_diff", { view: "patch", path: null, offset: 0 }),
    message(JSON.stringify(forReviewer(obi))),
  ];
  const outputs = [];
  const raw = await investigate({
    directory, index, role: "obi-wan", reviewer: obi, apiKey: "fixture", instructions: "Review the change.",
  }, {
    fetch: async (_url, options) => {
      const { input, tools } = JSON.parse(options.body);
      assert.ok(tools.some(tool => tool.name === "shell" && tool.type === "function"));
      assert.ok(tools.some(tool => tool.name === "patch" && tool.type === "custom"));
      const last = input.at(-1);
      if (last.type === "function_call_output") outputs.push(last.output);
      return response(steps.shift());
    },
  });
  assert.match(outputs[0], /eligible/);
  assert.equal(outputs[1].trim(), "42");
  assert.match(outputs[2], /expected-error/);
  assert.match(outputs[3], /original head/);
  assert.equal(JSON.parse(raw).verdict, "APPROVE");
});
