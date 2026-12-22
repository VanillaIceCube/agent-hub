"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { MCPServerStreamableHttp, RunContext } = require("@openai/agents");
const { context7Tool } = require("../../core/tools/context7");

test("Context7 accepts known IDs directly and resolves new library names without a catalog", async t => {
  const invoke = args => context7Tool.invoke(new RunContext({}), JSON.stringify(args));
  const server = MCPServerStreamableHttp.prototype;
  const connect = t.mock.method(server, "connect", async () => {});
  const close = t.mock.method(server, "close", async () => {});
  const lookup = t.mock.method(server, "callToolResult", async () => ({ content: [{ type: "text", text: "Public docs" }] }));
  const query = "How does TanStack Query v5 handle staleTime across server rendering and hydration?";
  const args = { operation: "query-docs", library: "/tanstack/query", query };
  await invoke({ ...args, operation: "other" });
  assert.equal(connect.mock.callCount(), 0);
  assert.equal((await invoke(args)).text, "Public docs");
  assert.deepEqual(lookup.mock.calls[0].arguments, ["query-docs", { libraryId: "/tanstack/query", query }]);
  await invoke({ operation: "resolve-library-id", library: "@tanstack/react-query", query });
  assert.deepEqual(lookup.mock.calls[1].arguments, ["resolve-library-id", { libraryName: "@tanstack/react-query", query }]);
  lookup.mock.mockImplementation(async () => { throw new Error("private error"); });
  assert.match(await invoke(args), /unavailable/);
  assert.equal(close.mock.callCount(), 3);
});
