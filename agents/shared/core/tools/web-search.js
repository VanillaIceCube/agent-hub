"use strict";

const { tool } = require("@openai/agents");
const { z } = require("zod");
const { filtered } = require("../scripts/repository-evidence");
const { pageSize } = require("../scripts/tool-page");

// Send the search query separately so review history is not forwarded to the search model.
function webSearch(client, model, signal) {
  return tool({
    name: "search_web",
    description: "Search the public web for any topic. Keep private data out of the query.",
    parameters: z.object({ query: z.string().trim().min(1) }),
    errorFunction: () => "Web search unavailable or invalid query.",
    async execute({ query }) {
      const result = await client.responses.create({
        model, store: false, max_tool_calls: 1, max_output_tokens: 2048,
        reasoning: { effort: "medium" },
        tools: [{ type: "web_search" }],
        tool_choice: "required",
        input: "Search the web and include source URLs.\n" + query,
      }, { signal });
      if (result.usage) console.log("Public search input tokens %d, output tokens %d", result.usage.input_tokens, result.usage.output_tokens);
      if (result.status !== "completed" || !result.output_text) return { status: "unavailable" };
      return { text: filtered(result.output_text.slice(0, pageSize)), truncated: result.output_text.length > pageSize };
    },
  });
}

module.exports = { webSearch };
