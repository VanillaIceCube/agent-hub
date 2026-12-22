"use strict";

const { messageTexts } = require("../../core/scripts/openai");

const TRIAGE_DEFAULTS = Object.freeze({
  model: "gpt-6-luna",
  reasoningEffort: "medium",
  maxOutputTokens: 16000,
});
const PRICING = Object.freeze({
  verified: "2026-11-06",
  source: "https://developers.openai.com/api/docs/models/gpt-6-luna",
  model: "gpt-6-luna",
  input: 0.10,
  cached_input: 0.01,
  output: 0.50,
  unit: "USD per million tokens",
  tier: "default",
});
const EFFORTS = ["none", "low", "medium", "high", "xhigh", "max"];

function triageSettings(env) {
  const model = env.MODEL || TRIAGE_DEFAULTS.model;
  if (model !== TRIAGE_DEFAULTS.model) throw new Error("Unsupported alert grouping model.");
  const effort = env.REASONING_EFFORT || TRIAGE_DEFAULTS.reasoningEffort;
  if (!EFFORTS.includes(effort)) throw new Error("Unsupported alert grouping reasoning effort.");
  const budget = Number(env.MAX_OUTPUT_TOKENS || TRIAGE_DEFAULTS.maxOutputTokens);
  if (!Number.isSafeInteger(budget) || budget < 1 || budget > 128000) throw new Error("Invalid alert grouping output-token budget (1..128000).");
  return { model, reasoning_effort: effort, max_output_tokens: budget };
}

function payload(env, { instructions, input }) {
  const settings = triageSettings(env);
  if (!["true", "false"].includes(env.ENABLE_WEB_SEARCH)) throw new Error("Invalid web-search configuration.");
  const body = {
    model: settings.model,
    instructions,
    input,
    max_output_tokens: settings.max_output_tokens,
    reasoning: { effort: settings.reasoning_effort },
  };
  if (env.ENABLE_WEB_SEARCH === "true") {
    body.tools = [{ type: "web_search", search_context_size: "medium" }];
    body.tool_choice = "required";
  }
  return body;
}

const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;

function requestUsage(response, model) {
  const usage = response?.usage;
  const input = count(usage?.input_tokens);
  const output = count(usage?.output_tokens);
  const cached = count(usage?.input_tokens_details?.cached_tokens);
  const reasoning = count(usage?.output_tokens_details?.reasoning_tokens);
  const pricedModel = response?.model === model && response.model === PRICING.model;
  const known = pricedModel && response.service_tier === PRICING.tier &&
    input !== null && output !== null && cached !== null && cached <= input && input <= 272000;
  return {
    input_tokens: input,
    cached_input_tokens: cached,
    output_tokens: output,
    reasoning_tokens: reasoning,
    estimated_known_token_cost_usd: known
      ? ((input - cached) * PRICING.input + cached * PRICING.cached_input + output * PRICING.output) / 1e6
      : null,
  };
}

function metrics(responses, elapsedMs, env) {
  const settings = triageSettings(env);
  // Pricing limits apply per request. A partial measurement cannot establish a total.
  const requests = responses.map(response => requestUsage(response, settings.model));
  const totals = {};
  for (const key of Object.keys(requests[0])) {
    totals[key] = requests.some(request => request[key] === null)
      ? null : requests.reduce((total, request) => total + request[key], 0);
  }
  return {
    ...settings,
    request_latency_ms: count(elapsedMs),
    ...totals,
    total_billed_cost_usd: null,
    pricing: PRICING,
    note: "Standard short-context token estimate only. Cache writes, tools, regional and other fees are excluded. " +
      "Missing measurements and total billed cost are null. Verify the dated rates before using this estimate.",
  };
}

function outputText(response) {
  if (Array.isArray(response?.output)) {
    return messageTexts(response.output).join("\n") || "OpenAI did not return usable output.";
  }
  if (response?.error?.message) {
    const { code, type } = response.error;
    const known = ["insufficient_quota", "rate_limit_exceeded", "context_length_exceeded",
      "invalid_api_key", "model_not_found", "permission_denied", "invalid_request_error",
      "server_error", "billing_hard_limit_reached", "organization_deactivated"];
    const category = known.find(value => value === code || value === type);
    return category ? `OpenAI API error: ${category}.` : "OpenAI API error: provider rejected the request.";
  }
  return "OpenAI did not return a response.";
}

function decodeResponse(raw) {
  let response;
  try {
    response = JSON.parse(raw);
  } catch {
    return { content: "OpenAI API error: the response was not valid JSON." };
  }
  return { response, content: outputText(response) };
}

module.exports = { triageSettings, payload, decodeResponse, metrics };
