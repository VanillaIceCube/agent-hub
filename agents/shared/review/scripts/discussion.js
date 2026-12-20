"use strict";

const { pullRequestParams } = require("../../core/scripts/github");

function clip(value, bytes) {
  let text = String(value || "");
  // Omit common credentials, email addresses and token-bearing URLs. This is
  // minimization, not a guarantee that arbitrary private prose contains no PII.
  text = text.replace(/https?:\/\/[^\s<>"']*[?&#](?:[^\s<>"']*)/gi, "[URL query omitted]")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[email omitted]")
    .replace(/\b(?:sk-[\w-]+|gh[pousr]_[\w]+)\b/g, "[credential omitted]");
  const buffer = Buffer.from(text);
  return buffer.length <= bytes ? text : buffer.subarray(0, bytes).toString("utf8").replace(/\ufffd$/, "");
}

async function reviewBotLogin(github, appSlug) {
  if (!appSlug) appSlug = (await github.rest.apps.getAuthenticated()).data?.slug;
  return appSlug ? `${appSlug}[bot]` : "";
}

async function identity(github, appSlug) {
  const login = await reviewBotLogin(github, appSlug);
  if (!/^[a-z0-9][a-z0-9-]*\[bot\]$/.test(login)) throw new Error("App identity unavailable");
  const { data } = await github.rest.users.getByUsername({ username: login });
  if (data.type !== "Bot" || data.login !== login || !Number.isSafeInteger(data.id)) throw new Error("App bot identity invalid");
  return { login, id: data.id };
}

module.exports = { clip, identity, reviewBotLogin };
module.exports = { clip, identity, reviewBotLogin };
