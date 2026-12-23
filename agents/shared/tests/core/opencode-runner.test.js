"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { modelSettings } = require("../../core/scripts/openai");
const { repositoryEvidenceTool } = require("../../core/tools/repository");
const { runOpenCodeAgent } = require("../../core/scripts/opencode-runner");
const { response, message, simulateOpenCode } = require("../fixtures/responses");

test("the host controls the model, project, schema and budget across OpenCode turns", async () => {
  const format = { type: "json_object" };
  const body = { ...modelSettings(), instructions: "trusted policy", input: "report", text: { format }, max_output_tokens: 4096 };
  const usage = [];
  const result = await runOpenCodeAgent({
    body, apiKey: "synthetic", projectId: "project", tools: () => [repositoryEvidenceTool("VanillaIceCube/notoli")], calls: {},
    signal: AbortSignal.timeout(5000), onResponse: value => usage.push(value.usage),
  }, {
    run: simulateOpenCode,
    fetch: async (url, options) => {
      assert.equal(String(url), "https://api.openai.com/v1/responses");
      const headers = new Headers(options.headers);
      assert.equal(headers.get("openai-project"), "project");
      assert.equal(headers.get("authorization"), "Bearer synthetic");
      const sent = JSON.parse(options.body);
      assert.equal(sent.input[0].content, "report");
      assert.equal(sent.instructions, "trusted policy");
      assert.equal(sent.model, body.model);
      assert.equal(sent.reasoning.effort, "medium");
      assert.equal(sent.max_output_tokens, 4096);
      assert.deepEqual(sent.text.format, format);
      assert.equal(sent.store, false);
      return response(message("{}"));
    },
  });
  assert.equal(result.status, "completed");
  assert.equal(usage[0].input_tokens, 101);
});

test("a tool cannot smuggle files or remote images into a split text result", async () => {
  for (const part of [{ type: "input_image", image_url: "https://example.com" }, { type: "input_file", file_id: "other" }]) {
    const input = [{ type: "function_call_output", output: [{ type: "input_text", text: "log" }, part] }];
    await assert.rejects(runOpenCodeAgent({
      body: modelSettings(), apiKey: "fixture", tools: () => [repositoryEvidenceTool("VanillaIceCube/notoli")], calls: {},
    }, {
      fetch: assert.fail,
      run: (_, handle) => handle("/v1/responses", JSON.stringify({ input, tools: [] })),
    }), /Unexpected OpenCode input/);
  }
});
