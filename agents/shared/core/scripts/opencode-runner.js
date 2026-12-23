"use strict";

const { OpenAI } = require("openai");
const { runOpenCodeContainer } = require("./opencode-container");
const { nativeFunctions } = require("./opencode-session");
const { createToolServer } = require("./tool-server");

const terminalEvents = new Set(["response.completed", "response.incomplete", "response.failed"]);

function normalizeToolOutput(item) {
  // OpenCode reports nonzero exits as separate text parts for the command output and error.
  if (item.type !== "function_call_output" || !Array.isArray(item.output)) return item;
  if (!item.output.every(part => part?.type === "input_text" && typeof part.text === "string")) {
    throw new Error("Unexpected OpenCode input");
  }
  return { ...item, output: item.output.map(part => part.text).join("\n") };
}

// Only text and local tool exchanges belong to this session. In particular, reject references
// to other Responses API items, uploaded files and remote images from the offline workspace.
function isAgentInput(item) {
  if (item.type === "reasoning" || item.type === "function_call" || item.type === "custom_tool_call") return true;
  if (item.type === "function_call_output" || item.type === "custom_tool_call_output") return typeof item.output === "string";
  if (item.type !== "message") return false;
  return typeof item.content === "string" || (Array.isArray(item.content) &&
    item.content.every(part => part.type === "input_text" || part.type === "output_text"));
}

async function runOpenCodeAgent({ role, directory, apiKey, projectId, body, tools: createTools, calls, reads, pendingReads,
  signal, onResponse }, { fetch = globalThis.fetch, run = runOpenCodeContainer } = {}) {
  const { model, reasoning, instructions, input: prompt, max_output_tokens, text } = body;
  const settings = { model, reasoning };
  const client = new OpenAI({ apiKey, project: projectId, baseURL: "https://api.openai.com/v1", fetch,
    maxRetries: 0, timeout: 180000 });
  const toolServer = createToolServer(createTools(client, settings, signal), calls, reads, pendingReads);
  let requests = 0;
  let answer;
  let lastCallId;

  async function requestModel(input, tools) {
    if (requests >= 48) throw new Error("OpenCode reached the turn limit.");
    requests++;
    let events = "";
    let terminal;
    try {
      const stream = await client.responses.create({
        ...settings, instructions, input, stream: true, store: false,
        tools: body.tools ? [...tools, ...body.tools] : tools,
        tool_choice: requests === 1 ? body.tool_choice : undefined,
        parallel_tool_calls: false, max_output_tokens, include: ["reasoning.encrypted_content"],
        text,
      }, { signal });
      for await (const event of stream) {
        events += "event: " + event.type + "\ndata: " + JSON.stringify(event) + "\n\n";
        if (terminalEvents.has(event.type)) terminal = event;
      }
    } finally {
      onResponse(terminal?.response);
    }
    if (terminal?.type !== "response.completed" || terminal.response?.status !== "completed") {
      throw new Error("Incomplete model response");
    }
    return { response: terminal.response, events };
  }

  async function handleOpenCodeRequest(route, rawBody) {
    if (route === "/mcp") return toolServer.handleRequest(rawBody);
    if (route !== "/v1/responses" || answer) throw new Error("Unexpected OpenCode request");
    const request = JSON.parse(rawBody);
    request.input = request.input.map(normalizeToolOutput);
    if (!request.input.every(isAgentInput)) throw new Error("Unexpected OpenCode input");
    if (lastCallId) {
      const result = request.input.findLast(item => item.call_id === lastCallId && item.type.endsWith("_call_output"));
      if (!result) throw new Error("Missing OpenCode tool result");
      toolServer.confirmDelivery(result.output);
    }
    const allowedTools = request.tools.filter(tool => {
      if (tool.type === "custom") return tool.name === "patch";
      return tool.type === "function" && (nativeFunctions.includes(tool.name) || toolServer.toolNames.includes(tool.name));
    });
    if (!toolServer.toolNames.every(name => allowedTools.some(tool => tool.name === name))) {
      throw new Error("OpenCode tools unavailable");
    }

    const { response, events } = await requestModel(request.input, allowedTools);
    const call = response.output.find(item => item.type === "function_call" || item.type === "custom_tool_call");
    lastCallId = call?.call_id;
    toolServer.expectCall(call);
    if (call?.name === "shell" || call?.name === "patch") calls[call.name]++;
    if (!call) answer = response;
    return new Response(events, { headers: { "content-type": "text/event-stream" } });
  }

  await run({ directory, role, settings, signal, prompt }, handleOpenCodeRequest);
  if (!answer) throw new Error("Incomplete model response");
  return answer;
}

module.exports = { runOpenCodeAgent };
