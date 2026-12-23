"use strict";

const { OpenAI } = require("openai");
const schema = require("../config/review.schema.json");
const { isPassingVerdict, parseReview } = require("./validate-verdict");
const { messageTexts, modelSettings } = require("../../core/scripts/openai");
const { runOpenCode } = require("./opencode-container");
const { createReviewToolServer } = require("./review-tool-server");

const nativeToolNames = ["read", "glob", "grep", "shell", "edit", "write"];

// Only text and local tool exchanges belong to this session. In particular, reject references
// to other Responses API items, uploaded files and remote images from the offline workspace.
function isReviewInput(item) {
  if (item.type === "reasoning" || item.type === "function_call" || item.type === "custom_tool_call") return true;
  if (item.type === "function_call_output" || item.type === "custom_tool_call_output") return typeof item.output === "string";
  if (item.type !== "message") return false;
  return typeof item.content === "string" || (Array.isArray(item.content) &&
    item.content.every(part => part.type === "input_text" || part.type === "output_text"));
}

async function investigate({ role, apiKey, model, reasoningEffort, instructions, index, directory },
  { fetch = globalThis.fetch, run = runOpenCode } = {}) {
  if (!apiKey) throw new Error("Missing reviewer key");
  const settings = modelSettings(model, reasoningEffort);
  const signal = AbortSignal.timeout(20 * 60000);
  const client = new OpenAI({ apiKey, baseURL: "https://api.openai.com/v1", fetch, maxRetries: 0, timeout: 180000 });
  const reads = new Set();
  const calls = { get_diff: 0, read_evidence: 0, search_web: 0, shell: 0, patch: 0 };
  const toolServer = createReviewToolServer(index, reads, calls, client, settings, signal);
  const usage = { requests: 0, inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 };
  const start = Date.now();
  let verdict;
  let lastCallId;

  async function handleOpenCodeRequest(route, body) {
    if (route === "/mcp") return toolServer.handleRequest(body);
    if (route !== "/v1/responses" || verdict) throw new Error("Unexpected OpenCode request");
    if (usage.requests >= 48) throw new Error("Reviewer reached the turn limit.");
    const request = JSON.parse(body);
    if (!request.input.every(isReviewInput)) throw new Error("Unexpected OpenCode input");
    if (lastCallId && !request.input.some(item => item.call_id === lastCallId && item.type.endsWith("_call_output"))) {
      throw new Error("Missing OpenCode tool result");
    }
    const allowedTools = request.tools.filter(tool => {
      if (tool.type === "custom") return tool.name === "patch";
      return tool.type === "function" && (nativeToolNames.includes(tool.name) || toolServer.toolNames.includes(tool.name));
    });
    if (!toolServer.toolNames.every(name => allowedTools.some(tool => tool.name === name))) {
      throw new Error("Review tools unavailable");
    }

    // The offline CLI chooses the next step. The host owns the endpoint, credentials, budget and verdict.
    usage.requests++;
    const stream = await client.responses.create({
      ...settings, instructions, input: request.input, tools: allowedTools, stream: true, store: false,
      parallel_tool_calls: false, max_output_tokens: 8192, include: ["reasoning.encrypted_content"],
      text: { format: { type: "json_schema", name: "review", strict: true, schema } },
    }, { signal });
    let events = "";
    let completed;
    for await (const event of stream) {
      events += "event: " + event.type + "\ndata: " + JSON.stringify(event) + "\n\n";
      if (event.type === "response.completed") completed = event.response;
    }
    if (completed?.status !== "completed") throw new Error("Incomplete model response");
    const { input_tokens, input_tokens_details, output_tokens } = completed.usage;
    usage.inputTokens += input_tokens;
    usage.outputTokens += output_tokens;
    const cached = input_tokens_details?.cached_tokens;
    usage.cachedInputTokens = usage.cachedInputTokens !== null && Number.isSafeInteger(cached)
      ? usage.cachedInputTokens + cached : null;

    const call = completed.output.find(item => item.type === "function_call" || item.type === "custom_tool_call");
    lastCallId = call?.call_id;
    toolServer.expectCall(call?.name.startsWith("jv_") ? call : null);
    if (call?.name === "shell" || call?.name === "patch") calls[call.name]++;
    if (!call) verdict = parseReview(messageTexts(completed.output).join(""));
    return new Response(events, { headers: { "content-type": "text/event-stream" } });
  }

  try {
    await run({
      directory, role, settings, signal,
      prompt: "Read evidence.json with jv_read_evidence and inspect the patch with jv_get_diff. Return only the JSON verdict.",
    }, handleOpenCodeRequest);
    if (!verdict) throw new Error("Incomplete model response");
    if (verdict.verdict !== "INCOMPLETE" && (!reads.has("patch") || !reads.has("index"))) {
      throw new Error("Missing review evidence");
    }
    if (isPassingVerdict(verdict.verdict) && !reads.has("completePatch")) throw new Error("Incomplete patch coverage");
    return JSON.stringify(verdict);
  } finally {
    console.log("Review usage", JSON.stringify({
      ...usage, durationMs: Date.now() - start, calls, completePatch: reads.has("completePatch"),
    }));
  }
}

// Provider and CLI errors can contain private input or untrusted output.
function failureMessage(error) {
  if (error.message === "Invalid OpenAI model ID.") return "Check AGENT_HUB_PR_REVIEW_MODEL.";
  if (error.message === "Unsupported reasoning effort.") return "Check AGENT_HUB_PR_REVIEW_REASONING_EFFORT.";
  if (error.message === "Missing reviewer key") return "Missing reviewer OpenAI key.";
  if (error.message === "Missing review evidence") return "Reviewer did not inspect the evidence index and patch.";
  if (error.message === "Incomplete patch coverage") return "Passing review blocked. Some patch pages or changed files were unread.";
  if (error.message === "Review tools unavailable") return "OpenCode could not load the shared review tools.";
  if (error.message === "Unexpected OpenCode input" || error.message === "Missing OpenCode tool result") {
    return "OpenCode sent an unsupported input or an incomplete tool exchange.";
  }
  if (error.message === "OpenCode session failed") return "Offline OpenCode session failed. Check the container and runtime.";
  if (Number.isInteger(error.status)) return "OpenAI request failed with HTTP " + error.status + ".";
  if (error.message === "Reviewer reached the turn limit.") return error.message;
  if (/timeout|timed out|abort/i.test(error.message)) return "Reviewer ran out of time.";
  return "Review failed. Check OpenCode connectivity, tool availability and structured output.";
}

module.exports = { investigate, failureMessage };
