"use strict";

const { tool } = require("@openai/agents");
const { z } = require("zod");
const { libraries, topics, allowedDomains } = require("../config/research.json");
const { filtered } = require("../scripts/repository-evidence");
const { pageSize } = require("../scripts/tool-page");

// Only the isolated request can search the web. It never receives PR evidence or review history.
function webSearch(client, model, signal) {
  return tool({
    name: "search_public_docs",
    description: "Look up a public library and documentation topic on approved domains.",
    parameters: z.object({ library: z.enum(libraries), topic: z.enum(topics) }),
    errorFunction: () => "Public documentation unavailable or invalid request.",
    async execute({ library, topic }) {
      const result = await client.responses.create({
        model, store: false, max_tool_calls: 1, max_output_tokens: 2048,
        reasoning: { effort: "medium" },
        tools: [{ type: "web_search", filters: { allowed_domains: allowedDomains } }],
        tool_choice: "required",
        input: "Find public documentation for " + library + " about " + topic + ". Include source URLs.",
      }, { signal });
      if (result.usage) console.log("Public search input tokens %d, output tokens %d", result.usage.input_tokens, result.usage.output_tokens);
      if (result.status !== "completed" || !result.output_text) return { status: "unavailable" };
      return { text: filtered(result.output_text.slice(0, pageSize)), truncated: result.output_text.length > pageSize };
    },
  });
}

module.exports = { webSearch };
