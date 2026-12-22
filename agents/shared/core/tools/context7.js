"use strict";

const { MCPServerStreamableHttp, tool } = require("@openai/agents");
const { z } = require("zod");
const { filtered } = require("../scripts/repository-evidence");
const { pageSize } = require("../scripts/tool-page");

const publicQuery = z.string().trim().min(1).max(300).refine(value =>
  !/[:@\\\r\n]/.test(value) && filtered(value) === value);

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

const context7Tool = tool({
  name: "context7",
  description: "Public documentation only. Resolve a public library name, then query its returned library ID. Never send private data.",
  parameters: z.object({ operation: z.enum(["resolve-library-id", "query-docs"]), library: publicQuery, query: publicQuery }),
  errorFunction: () => "Context7 unavailable or invalid public query.",
  execute: context7,
});

module.exports = { context7Tool };
