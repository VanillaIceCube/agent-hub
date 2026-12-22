"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { MCPServerStreamableHttp, RunContext } = require("@openai/agents");
const { context7Tool } = require("../../core/tools/context7");

test("Context7 only receives public documentation requests and closes after errors", async t => {
  const invoke = args => context7Tool.invoke(new RunContext({}), JSON.stringify(args));
  const server = MCPServerStreamableHttp.prototype;
  const connect = t.mock.method(server, "connect", async () => {});
  const close = t.mock.method(server, "close", async () => {});
  const lookup = t.mock.method(server, "callToolResult", async () => ({ content: [{ type: "text", text: "docs" }] }));
  const args = { operation: "resolve-library-id", library: "react", query: "using Suspense" };
  await invoke({ ...args, query: "https://private.example" });
  await invoke({ ...args, operation: "other" });
  assert.equal(connect.mock.callCount(), 0);
  assert.equal((await invoke(args)).text, "docs");
  assert.deepEqual(lookup.mock.calls[0].arguments, ["resolve-library-id", { libraryName: "react", query: args.query }]);
  lookup.mock.mockImplementation(async () => { throw new Error("private error"); });
  assert.match(await invoke({ ...args, operation: "query-docs", library: "/facebook/react" }), /unavailable/);
  assert.equal(close.mock.callCount(), 2);
});
