"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { RunContext } = require("@openai/agents");
const { webSearch } = require("../../core/tools/web-search");

test("web search accepts arbitrary topics and sites without forwarding the review context", async t => {
  const create = t.mock.fn(async () => ({ status: "completed", output_text: "Public docs", usage: { input_tokens: 4, output_tokens: 5 } }));
  const search = webSearch({ responses: { create } }, { model: "fixture-model", reasoning: { effort: "medium" } }, AbortSignal.timeout(10000));
  const invoke = args => search.invoke(new RunContext({ private: "PRIVATE" }), JSON.stringify(args));
  const query = "site:sqlite.org vs site:duckdb.org: compare window frame defaults";
  assert.equal((await invoke({ query })).text, "Public docs");
  const [request] = create.mock.calls[0].arguments;
  assert.ok(request.input.includes(query));
  assert.doesNotMatch(JSON.stringify(request), /PRIVATE/);
  assert.equal(request.store, false);
  assert.equal(request.max_tool_calls, 1);
  assert.deepEqual(request.tools, [{ type: "web_search" }]);
  create.mock.mockImplementation(async () => { throw new Error("private error"); });
  assert.match(await invoke({ query }), /unavailable/);
});
