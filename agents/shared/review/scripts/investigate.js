"use strict";

const { OpenAI } = require("openai");
const schema = require("../config/review.schema.json");
const { isPassingVerdict, parseReview } = require("./validate-verdict");
const { messageTexts, modelSettings } = require("../../core/scripts/openai");
const { runOpenCode } = require("./opencode-container");
const { nativeFunctions } = require("./opencode-session");
const { createReviewToolServer } = require("./review-tool-server");

const terminalEvents = new Set(["response.completed", "response.incomplete", "response.failed"]);

function tokenTotal(previous, count) {
  return previous !== null && Number.isSafeInteger(count) ? previous + count : null;
}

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

  async function requestModel(input, tools) {
    if (usage.requests >= 48) throw new Error("Reviewer reached the turn limit.");
    usage.requests++;
    let events = "";
    let terminal;
    try {
      const stream = await client.responses.create({
        ...settings, instructions, input, tools, stream: true, store: false,
        parallel_tool_calls: false, max_output_tokens: 8192, include: ["reasoning.encrypted_content"],
        text: { format: { type: "json_schema", name: "review", strict: true, schema } },
      }, { signal });
      for await (const event of stream) {
        events += "event: " + event.type + "\ndata: " + JSON.stringify(event) + "\n\n";
        if (terminalEvents.has(event.type)) terminal = event;
      }
    } finally {
      const tokens = terminal?.response?.usage;
      usage.inputTokens = tokenTotal(usage.inputTokens, tokens?.input_tokens);
      usage.outputTokens = tokenTotal(usage.outputTokens, tokens?.output_tokens);
      usage.cachedInputTokens = tokenTotal(usage.cachedInputTokens, tokens?.input_tokens_details?.cached_tokens);
    }
    if (terminal?.type !== "response.completed" || terminal.response?.status !== "completed") {
      throw new Error("Incomplete model response");
    }
    return { output: terminal.response.output, events };
  }

  async function handleOpenCodeRequest(route, body) {
    if (route === "/mcp") return toolServer.handleRequest(body);
    if (route !== "/v1/responses" || verdict) throw new Error("Unexpected OpenCode request");
    const request = JSON.parse(body);
    if (!request.input.every(isReviewInput)) throw new Error("Unexpected OpenCode input");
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
      throw new Error("Review tools unavailable");
    }

    const { output, events } = await requestModel(request.input, allowedTools);
    const call = output.find(item => item.type === "function_call" || item.type === "custom_tool_call");
    lastCallId = call?.call_id;
    toolServer.expectCall(call);
    if (call?.name === "shell" || call?.name === "patch") calls[call.name]++;
    if (!call) {
      try {
        verdict = parseReview(messageTexts(output).join(""));
      } catch {
        throw new Error("Invalid review verdict");
      }
    }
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
const safeMessages = {
  "Invalid OpenAI model ID.": "Check AGENT_HUB_PR_REVIEW_MODEL.",
  "Unsupported reasoning effort.": "Check AGENT_HUB_PR_REVIEW_REASONING_EFFORT.",
  "Missing reviewer key": "Missing reviewer OpenAI key.",
  "Missing review evidence": "Reviewer did not inspect the evidence index and patch.",
  "Undelivered review evidence": "OpenCode did not return the full evidence page to the model.",
  "Incomplete patch coverage": "Passing review blocked. Some patch pages or changed files were unread.",
  "Review tools unavailable": "OpenCode could not load the shared review tools.",
  "Unexpected OpenCode input": "OpenCode sent unsupported input to the runner.",
  "Missing OpenCode tool result": "OpenCode omitted the preceding tool result.",
  "Oversized OpenCode request": "OpenCode exceeded the relay request size limit.",
  "OpenCode container failed": "Offline review failed. Check Docker, workspace extraction and container limits.",
  "OpenCode session failed": "The OpenCode CLI failed during the offline review.",
  "Incomplete model response": "The review ended without a complete model response.",
  "Invalid review verdict": "The model returned a verdict that failed review validation.",
};

function failureMessage(error) {
  if (Object.hasOwn(safeMessages, error.message)) return safeMessages[error.message];
  if (Number.isInteger(error.status)) return "OpenAI request failed with HTTP " + error.status + ".";
  if (error.message === "Reviewer reached the turn limit.") return error.message;
  if (/timeout|timed out|abort/i.test(error.message)) return "Reviewer ran out of time.";
  return "Review failed. Check OpenCode connectivity, tool availability and structured output.";
}

module.exports = { investigate, failureMessage };
