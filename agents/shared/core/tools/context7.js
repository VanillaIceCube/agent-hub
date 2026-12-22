"use strict";

const { MCPServerStreamableHttp, tool } = require("@openai/agents");
const { z } = require("zod");
const { filtered } = require("../scripts/repository-evidence");
const { pageSize } = require("../scripts/tool-page");
const { libraries, topics } = require("../config/research.json");

async function context7({ operation, library, query }) {
  const server = new MCPServerStreamableHttp({
    name: "Context7", url: "https://mcp.context7.com/mcp", requestInit: { redirect: "error" },
    clientSessionTimeoutSeconds: 20, timeout: 20000,
  });
  try {
    await server.connect();
    const args = operation === "resolve-library-id" ? { libraryName: library, query } : { libraryId: library, query };
    const result = await server.callToolResult(operation, args);
    const text = result.content.filter(item => item.type === "text").map(item => item.text).join("\n");
    if (result.isError || !text) return { status: "unavailable" };
    return { text: filtered(text.slice(0, pageSize)), truncated: text.length > pageSize };
  } finally {
    await server.close();
  }
}

function context7Tool() {
  const resolved = new Set();
  return tool({
    name: "context7",
    description: "Resolve a public library name, then use its returned ID with query-docs. Supported names: " + libraries.join(", "),
    parameters: z.object({
      operation: z.enum(["resolve-library-id", "query-docs"]), library: z.string(), query: z.enum(topics),
    }),
    errorFunction: () => "Context7 unavailable or invalid public query.",
    async execute(input) {
      const resolve = input.operation === "resolve-library-id";
      const allowed = resolve ? libraries.includes(input.library) : resolved.has(input.library);
      if (!allowed) return { status: "Unknown public library or unresolved ID" };
      const result = await context7(input);
      if (resolve && result.text) {
        for (const match of result.text.matchAll(/Library ID:\s*(\/[\w.-]+\/[\w.-]+)(?=\s|$)/gi)) {
          resolved.add(match[1]);
        }
      }
      return result;
    },
  });
}

module.exports = { context7Tool };
