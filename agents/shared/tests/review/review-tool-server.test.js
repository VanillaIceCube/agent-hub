"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { Client } = require("@modelcontextprotocol/client");
const { createReviewToolServer } = require("../../review/scripts/review-tool-server");
const { reviewWorkspace } = require("../fixtures/review-workspace");
const { call } = require("../fixtures/responses");

async function invoke(server, name, args) {
  const reply = await server.handleRequest(JSON.stringify({
    jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args },
  }));
  return (await reply.json()).result;
}

test("unrequested, changed or replayed tool calls cannot claim coverage", async t => {
  const calls = { get_diff: 0 };
  const reads = new Set();
  const server = createReviewToolServer(reviewWorkspace(t), reads, calls);
  const patch = { view: "patch", path: null, offset: 0 };
  assert.ok((await invoke(server, "get_diff", patch)).isError);
  server.expectCall(call("get_diff", { ...patch, view: "files" }));
  assert.ok((await invoke(server, "get_diff", patch)).isError);
  assert.equal(reads.size, 0);
  server.expectCall(call("get_diff", patch));
  assert.match((await invoke(server, "get_diff", patch)).content[0].text, /\+added/);
  assert.ok(reads.has("completePatch"));
  assert.ok((await invoke(server, "get_diff", patch)).isError);
  assert.equal(calls.get_diff, 1);
});

test("Context7 results cross MCP and a lookup failure keeps private details out of the session", async t => {
  const server = createReviewToolServer(reviewWorkspace(t), new Set(), {});
  const args = { operation: "query-docs", library: "/nodejs/node", query: "node:test timeout" };
  t.mock.method(Client.prototype, "connect", async () => {});
  const lookup = t.mock.method(Client.prototype, "callTool", async () => ({ content: [{ type: "text", text: "Public docs" }] }));
  server.expectCall(call("context7", args));
  assert.match((await invoke(server, "context7", args)).content[0].text, /Public docs/);
  lookup.mock.mockImplementation(async () => { throw new Error("private details"); });
  server.expectCall(call("context7", args));
  const failure = await invoke(server, "context7", args);
  assert.ok(failure.isError);
  assert.doesNotMatch(JSON.stringify(failure), /private details/);
});
