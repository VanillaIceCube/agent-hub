"use strict";

const { isDeepStrictEqual } = require("node:util");
const { McpServer, WebStandardStreamableHTTPServerTransport } = require("@modelcontextprotocol/server");
const { gitTools } = require("../../core/tools/git");
const { evidenceTool } = require("../../core/tools/evidence");
const { context7Tool } = require("../../core/tools/context7");
const { webSearch } = require("../../core/tools/web-search");

function reviewTools(index, reads, calls, client, settings, signal) {
  const tools = [...gitTools(index, reads), evidenceTool(index, reads), context7Tool, webSearch(client, settings, signal)];
  const names = tools.map(tool => "jv_" + tool.name);
  let pending;

  // A process in the scratch copy cannot mark pages as read or run a search on its own.
  function expect(call) {
    pending = call && { name: call.name, args: JSON.parse(call.arguments) };
  }

  async function handle(body) {
    const server = new McpServer({ name: "jv", version: "1" });
    for (const tool of tools) {
      server.registerTool(tool.name, { description: tool.description, inputSchema: tool.parameters }, async args => {
        if (pending?.name !== "jv_" + tool.name || !isDeepStrictEqual(args, pending.args)) {
          return { isError: true, content: [{ type: "text", text: "Unrequested tool call." }] };
        }
        pending = null;
        if (Object.hasOwn(calls, tool.name)) calls[tool.name]++;
        try {
          const result = await tool.execute(args);
          return { content: [{ type: "text", text: JSON.stringify(result) }] };
        } catch {
          return { isError: true, content: [{ type: "text", text: tool.name + " unavailable." }] };
        }
      });
    }
    const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
    await server.connect(transport);
    try {
      return await transport.handleRequest(new Request("http://localhost/mcp", {
        method: "POST", body, headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      }));
    } finally {
      await server.close();
    }
  }
  return { names, expect, handle };
}

module.exports = { reviewTools };
