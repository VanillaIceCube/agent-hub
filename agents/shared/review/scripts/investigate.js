"use strict";

const { Agent, OpenAIResponsesModel, Runner, setTracingDisabled } = require("@openai/agents");
const { OpenAI } = require("openai");
const schema = require("../config/review.schema.json");
const { isPassingVerdict, parseReview } = require("./validate-verdict");
const { gitTools } = require("../../core/tools/git");
const { evidenceTool } = require("../../core/tools/evidence");
const { context7Tool } = require("../../core/tools/context7");
const { modelSettings } = require("../../core/scripts/openai");
const { webSearch } = require("../../core/tools/web-search");

setTracingDisabled(true);

async function investigate({ role, apiKey, model, reasoningEffort, instructions, index }, fetch = globalThis.fetch) {
  if (!apiKey) throw new Error("Missing reviewer key");
  const reads = new Set();
  const settings = modelSettings(model, reasoningEffort);
  const signal = AbortSignal.timeout(20 * 60000);
  const client = new OpenAI({ apiKey, fetch, maxRetries: 0, timeout: 180000 });
  const reviewer = new Agent({
    name: role,
    instructions,
    model: new OpenAIResponsesModel(client, settings.model),
    modelSettings: {
      reasoning: settings.reasoning, maxTokens: 8192, store: false,
      providerData: { include: ["reasoning.encrypted_content"] },
      parallelToolCalls: false, retry: { maxRetries: 0 },
    },
    tools: [...gitTools(index, reads), evidenceTool(index, reads), context7Tool, webSearch(client, settings, signal)],
    outputType: { type: "json_schema", name: "review", strict: true, schema },
  });

  const runner = new Runner({ tracingDisabled: true });
  const result = await runner.run(reviewer, "Read evidence.json and inspect the PR patch before returning your verdict.", {
    maxTurns: 24, signal,
  });
  const usage = result.rawResponses.map(response => response.usage);
  const input = usage.reduce((sum, turn) => sum + turn.inputTokens, 0);
  const output = usage.reduce((sum, turn) => sum + turn.outputTokens, 0);
  console.log("Review requests excluding public searches %d, input tokens %d, output tokens %d", usage.length, input, output);

  const raw = JSON.stringify(result.finalOutput);
  const review = parseReview(raw);
  if (review.verdict !== "INCOMPLETE" && (!reads.has("patch") || !reads.has("index"))) {
    throw new Error("Missing review evidence");
  }
  if (isPassingVerdict(review.verdict) && !reads.has("completePatch")) {
    throw new Error("Incomplete patch coverage");
  }
  return raw;
}

// SDK errors can include request data, tool output or the untrusted model response.
function failureMessage(error) {
  if (error.message === "Invalid OpenAI model ID.") return "Check AGENT_HUB_PR_REVIEW_MODEL.";
  if (error.message === "Unsupported reasoning effort.") return "Check AGENT_HUB_PR_REVIEW_REASONING_EFFORT.";
  if (error.message === "Missing reviewer key") return "Missing reviewer OpenAI key.";
  if (error.message === "Missing review evidence") return "Reviewer did not inspect the evidence index and patch.";
  if (error.message === "Incomplete patch coverage") return "Passing review blocked. Some patch pages or changed files were unread.";
  if (Number.isInteger(error.status)) return "OpenAI request failed with HTTP " + error.status + ".";
  if (/max.*turn/i.test(error.message)) return "Reviewer reached the turn limit.";
  if (/timeout|timed out|abort/i.test(error.message)) return "Reviewer ran out of time.";
  return "Review failed. Check SDK connectivity, tool availability and structured output.";
}

module.exports = { investigate, failureMessage };
