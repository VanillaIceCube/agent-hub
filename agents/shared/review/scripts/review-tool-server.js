"use strict";

const { isDeepStrictEqual } = require("node:util");
const { McpServer, WebStandardStreamableHTTPServerTransport } = require("@modelcontextprotocol/server");
const { gitTools } = require("../../core/tools/git");
const { evidenceTool } = require("../../core/tools/evidence");
const { context7Tool } = require("../../core/tools/context7");
const { webSearch } = require("../../core/tools/web-search");

function createReviewToolServer(index, reads, calls, client, settings, signal) {
  const pendingReads = new Set();
  const tools = [
    ...gitTools(index, pendingReads), evidenceTool(index, pendingReads),
    context7Tool, webSearch(client, settings, signal),
  ];
  const toolNames = tools.map(tool => "jv_" + tool.name);
  let pendingCall;
  let evidenceText;

  // A process in the scratch copy cannot mark pages as read or run a search on its own.
  function expectCall(call) {
    pendingCall = null;
    if (!call?.name.startsWith("jv_")) return;
    const tool = tools.find(tool => "jv_" + tool.name === call.name);
    if (!tool) throw new Error("Review tools unavailable");
    const args = tool.parameters.safeParse(JSON.parse(call.arguments));
    if (args.success) pendingCall = { tool, args: args.data };
  }

  // A tool can finish even if OpenCode loses its reply before the next model request.
  function confirmDelivery(output) {
    if (!pendingReads.size) return;
    if (output !== evidenceText) throw new Error("Undelivered review evidence");
    for (const read of pendingReads) reads.add(read);
    pendingReads.clear();
    evidenceText = undefined;
  }

  async function handleRequest(body) {
    const server = new McpServer({ name: "jv", version: "1" });
    for (const tool of tools) {
      server.registerTool(tool.name, { description: tool.description, inputSchema: tool.parameters }, async args => {
        if (pendingCall?.tool !== tool || !isDeepStrictEqual(args, pendingCall.args)) {
          return { isError: true, content: [{ type: "text", text: "Unrequested tool call." }] };
        }
        pendingCall = null;
        if (Object.hasOwn(calls, tool.name)) calls[tool.name]++;
        try {
          const text = JSON.stringify(await tool.execute(args));
          if (pendingReads.size) evidenceText = text;
          return { content: [{ type: "text", text }] };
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
  return { toolNames, expectCall, confirmDelivery, handleRequest };
}

module.exports = { createReviewToolServer };
