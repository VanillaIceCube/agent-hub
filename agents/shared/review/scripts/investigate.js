"use strict";

const { isPassingVerdict, parseReview, reviewSchema } = require("./validate-verdict");
const { messageTexts, modelSettings } = require("../../core/scripts/openai");
const { runOpenCodeAgent } = require("../../core/scripts/opencode-runner");
const { gitTools } = require("../../core/tools/git");
const { evidenceTool } = require("../../core/tools/evidence");
const { context7Tool } = require("../../core/tools/context7");
const { webSearch } = require("../../core/tools/web-search");

function tokenTotal(previous, count) {
  return previous !== null && Number.isSafeInteger(count) ? previous + count : null;
}

async function investigate({ reviewer, role, apiKey, model, reasoningEffort, instructions, index, directory },
  runtime) {
  if (!apiKey) throw new Error("Missing reviewer key");
  const settings = modelSettings(model, reasoningEffort);
  const signal = AbortSignal.timeout(20 * 60000);
  const pendingReads = new Set();
  const reads = new Set();
  const calls = { get_diff: 0, read_evidence: 0, search_web: 0, shell: 0, patch: 0 };
  const usage = { requests: 0, inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 };
  const start = Date.now();
  try {
    const response = await runOpenCodeAgent({
      role, directory, apiKey, signal, calls, reads, pendingReads,
      body: {
        ...settings, instructions, max_output_tokens: 8192,
        input: "Read evidence.json with jv_read_evidence and inspect the patch with jv_get_diff. Return only the JSON verdict.",
        text: { format: { type: "json_schema", name: "review", strict: true, schema: reviewSchema(reviewer) } },
      },
      tools: client => [
        ...gitTools(index, pendingReads), evidenceTool(index, pendingReads),
        context7Tool, webSearch(client, settings, signal),
      ],
      onResponse(result) {
        usage.requests++;
        const tokens = result?.usage;
        usage.inputTokens = tokenTotal(usage.inputTokens, tokens?.input_tokens);
        usage.outputTokens = tokenTotal(usage.outputTokens, tokens?.output_tokens);
        usage.cachedInputTokens = tokenTotal(usage.cachedInputTokens, tokens?.input_tokens_details?.cached_tokens);
      },
    }, runtime);
    let verdict;
    try {
      verdict = parseReview(messageTexts(response.output).join(""), reviewer);
    } catch {
      throw new Error("Invalid review verdict");
    }
    if (verdict.verdict !== "INCOMPLETE" && (!reads.has("patch") || !reads.has("index"))) {
      throw new Error("Missing review evidence");
    }
    // A reviewer policy may turn a proposed change request into a passing verdict at publication.
    if (!reads.has("completePatch") && (isPassingVerdict(verdict.verdict) || reviewer.mayPass?.(verdict))) {
      throw new Error("Incomplete patch coverage");
    }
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
  "Undelivered evidence page": "OpenCode did not return the full evidence page to the model.",
  "Incomplete patch coverage": "Passing review blocked. Some patch pages or changed files were unread.",
  "OpenCode reached the turn limit.": "Reviewer reached the turn limit.",
  "OpenCode tools unavailable": "OpenCode could not load the shared review tools.",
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
  if (/timeout|timed out|abort/i.test(error.message)) return "Reviewer ran out of time.";
  return "Review failed. Check OpenCode connectivity, tool availability and structured output.";
}

module.exports = { investigate, failureMessage };
