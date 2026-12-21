"use strict";

const { limits } = require("../../agents/shared/core/scripts/policy");
const { createHash } = require("node:crypto");

function host(env) {
  if (!/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(env.REVIEW_GATEWAY_HOST || "") ||
      env.REVIEW_GATEWAY_HOST.endsWith("openai.com")) throw new Error("Review gateway required");
  return "https://" + env.REVIEW_GATEWAY_HOST;
}

async function gateway(env, operation, body = {}) {
  if (!/^[a-zA-Z0-9_-]{32,}$/.test(env.REVIEW_KEY || "") || env.REVIEW_KEY.startsWith("sk-")) {
    throw new Error("Dedicated metering credential required");
  }
  const key = [env.REVIEW_KEY, env.GITHUB_RUN_ID, env.GITHUB_RUN_ATTEMPT].join(".");
  const response = await fetch(host(env) + "/" + operation, {
    redirect: "error", method: "POST", signal: AbortSignal.timeout(8000),
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error("Budget, identity, duplicate or accounting check failed");
  return response.json();
}

async function finish(env) {
  const { calls, reservedMicroUSD } = await gateway(env, "finish");
  if (!Number.isSafeInteger(calls) || calls < 1 || calls > limits.modelCalls ||
      !Number.isSafeInteger(reservedMicroUSD) || reservedMicroUSD <= 0) throw new Error("Missing usage accounting");
  return { calls, reservedMicroUSD };
}

function digest(text) {
  return createHash("sha256").update(text).digest("hex");
}

module.exports = { host, digest, gateway, finish };
