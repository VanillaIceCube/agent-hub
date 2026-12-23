"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { Client } = require("@modelcontextprotocol/client");
const { createToolServer } = require("../../core/scripts/tool-server");
const { gitTools } = require("../../core/tools/git");
const { context7Tool } = require("../../core/tools/context7");
const { webSearch } = require("../../core/tools/web-search");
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
  const pending = new Set();
  const server = createToolServer(gitTools(reviewWorkspace(t), pending), calls, reads, pending);
  const patch = { view: "patch", path: null, offset: 0 };
  assert.ok((await invoke(server, "get_diff", patch)).isError);
  server.expectCall(call("get_diff", { ...patch, view: "files" }));
  assert.ok((await invoke(server, "get_diff", patch)).isError);
  assert.equal(reads.size, 0);
  server.expectCall(call("get_diff", patch));
  const output = (await invoke(server, "get_diff", patch)).content[0].text;
  assert.match(output, /\+added/);
  assert.equal(reads.size, 0);
  server.confirmDelivery(output);
  assert.ok(reads.has("completePatch"));
  assert.ok((await invoke(server, "get_diff", patch)).isError);
  assert.equal(calls.get_diff, 1);
});

test("search arguments are normalized before matching the authorized call", async t => {
  const create = t.mock.fn(async () => ({ status: "completed", output_text: "Public docs" }));
  const server = createToolServer([webSearch({ responses: { create } })], {});
  const args = { query: "  Node.js documentation " };
  server.expectCall(call("search_web", args));
  assert.ok((await invoke(server, "search_web", { query: "different topic" })).isError);
  assert.match((await invoke(server, "search_web", args)).content[0].text, /Public docs/);
  assert.ok((await invoke(server, "search_web", args)).isError);
  assert.equal(create.mock.callCount(), 1);
});

test("Context7 results cross MCP and a lookup failure keeps private details out of the session", async t => {
  const server = createToolServer([context7Tool], {});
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
