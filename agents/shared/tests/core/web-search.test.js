"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { RunContext } = require("@openai/agents");
const { webSearch } = require("../../core/tools/web-search");

test("only catalog selections reach a separate domain-restricted search", async t => {
  const create = t.mock.fn(async () => ({ status: "completed", output_text: "Public docs", usage: { input_tokens: 4, output_tokens: 5 } }));
  const search = webSearch({ responses: { create } }, "gpt-6-luna", AbortSignal.timeout(10000));
  const invoke = args => search.invoke(new RunContext({ private: "PRIVATE" }), JSON.stringify(args));
  const args = { library: "react", topic: "release notes" };
  await invoke({ ...args, library: "internal-fixture-42" });
  await invoke({ ...args, topic: "internal-fixture-42 Customer Example rollout issue" });
  assert.equal(create.mock.callCount(), 0);
  assert.equal((await invoke(args)).text, "Public docs");
  const [request] = create.mock.calls[0].arguments;
  assert.match(request.input, /react.*release notes/);
  assert.doesNotMatch(JSON.stringify(request), /PRIVATE/);
  assert.equal(request.store, false);
  assert.equal(request.max_tool_calls, 1);
  assert.equal(request.tools[0].type, "web_search");
  const domains = request.tools[0].filters.allowed_domains;
  assert.ok(domains.includes("docs.github.com"));
  assert.ok(domains.includes("developers.openai.com"));
  assert.ok(!domains.includes("github.com"));
  assert.ok(domains.every(domain => /^[a-z0-9.-]+$/.test(domain)));
});
