"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { Client } = require("@modelcontextprotocol/client");
const { context7Tool } = require("../../core/tools/context7");

test("Context7 accepts known IDs directly and resolves new library names without a catalog", async t => {
  const invoke = args => context7Tool.execute(context7Tool.parameters.parse(args));
  const server = Client.prototype;
  const connect = t.mock.method(server, "connect", async () => {});
  const close = t.mock.method(server, "close", async () => {});
  const lookup = t.mock.method(server, "callTool", async () => ({ content: [{ type: "text", text: "Public docs" }] }));
  const query = "How does TanStack Query v5 handle staleTime across server rendering and hydration?";
  const args = { operation: "query-docs", library: "/tanstack/query", query };
  assert.throws(() => invoke({ ...args, operation: "other" }));
  assert.equal(connect.mock.callCount(), 0);
  assert.equal((await invoke(args)).text, "Public docs");
  assert.deepEqual(lookup.mock.calls[0].arguments[0], { name: "query-docs", arguments: { libraryId: "/tanstack/query", query } });
  await invoke({ operation: "resolve-library-id", library: "@tanstack/react-query", query });
  assert.deepEqual(lookup.mock.calls[1].arguments[0], { name: "resolve-library-id", arguments: { libraryName: "@tanstack/react-query", query } });
  lookup.mock.mockImplementation(async () => { throw new Error("private error"); });
  await assert.rejects(invoke(args), /private error/);
  assert.equal(close.mock.callCount(), 3);
});
