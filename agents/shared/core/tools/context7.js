"use strict";

const { Client, StreamableHTTPClientTransport } = require("@modelcontextprotocol/client");
const { z } = require("zod");
const { filtered } = require("../scripts/repository-evidence");
const { pageSize } = require("../scripts/tool-page");

const context7Tool = {
  name: "context7",
  description: "Resolve any library name or query documentation directly with a known Context7 library ID.",
  parameters: z.object({
    operation: z.enum(["resolve-library-id", "query-docs"]),
    library: z.string().trim().min(1),
    query: z.string().trim().min(1),
  }),
  async execute({ operation, library, query }) {
    const client = new Client({ name: "agent-hub", version: "1" });
    const transport = new StreamableHTTPClientTransport(new URL("https://mcp.context7.com/mcp"), {
      requestInit: { redirect: "error" },
    });
    const signal = AbortSignal.timeout(20000);
    try {
      await client.connect(transport, { signal });
      const args = operation === "resolve-library-id" ? { libraryName: library, query } : { libraryId: library, query };
      const result = await client.callTool({ name: operation, arguments: args }, { signal });
      const text = result.content.filter(item => item.type === "text").map(item => item.text).join("\n");
      if (result.isError || !text) return { status: "unavailable" };
      return { text: filtered(text.slice(0, pageSize)), truncated: text.length > pageSize };
    } finally {
      await client.close();
    }
  },
};

module.exports = { context7Tool };
