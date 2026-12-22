"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { MCPServerStreamableHttp, RunContext } = require("@openai/agents");
const { context7Tool } = require("../../core/tools/context7");

test("Context7 only receives public documentation requests and closes after errors", async t => {
  const context7 = context7Tool();
  const invoke = args => context7.invoke(new RunContext({}), JSON.stringify(args));
  const server = MCPServerStreamableHttp.prototype;
  const connect = t.mock.method(server, "connect", async () => {});
  const close = t.mock.method(server, "close", async () => {});
  const docs = "Context7-compatible library ID: /facebook/react";
  const lookup = t.mock.method(server, "callToolResult", async () => ({ content: [{ type: "text", text: docs }] }));
  const args = { operation: "resolve-library-id", library: "react", query: "API reference and examples" };
  await invoke({ ...args, query: "https://private.example" });
  await invoke({ ...args, query: "internal-fixture-42 Customer Example rollout issue" });
  await invoke({ ...args, library: "internal-fixture-42" });
  const query = { ...args, operation: "query-docs", library: "/facebook/react" };
  await invoke(query);
  await invoke({ ...args, operation: "other" });
  assert.equal(connect.mock.callCount(), 0);
  assert.equal((await invoke(args)).text, docs);
  assert.deepEqual(lookup.mock.calls[0].arguments, ["resolve-library-id", { libraryName: "react", query: args.query }]);
  await invoke({ ...query, library: "/private/customer" });
  await context7Tool().invoke(new RunContext({}), JSON.stringify(query));
  assert.equal(connect.mock.callCount(), 1);
  assert.equal((await invoke(query)).text, docs);
  assert.deepEqual(lookup.mock.calls[1].arguments, ["query-docs", { libraryId: "/facebook/react", query: args.query }]);
  lookup.mock.mockImplementation(async () => { throw new Error("private error"); });
  assert.match(await invoke(query), /unavailable/);
  assert.equal(close.mock.callCount(), 3);
});
