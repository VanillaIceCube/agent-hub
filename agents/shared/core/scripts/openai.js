"use strict";

const https = require("node:https");

function requestResponse(body, { apiKey, projectId, timeout = 180_000 }) {
  return new Promise((resolve, reject) => {
    const request = https.request("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        "OpenAI-Project": projectId,
      },
      signal: AbortSignal.timeout(timeout),
    }, response => {
      if (response.statusCode >= 400) {
        const retryAfter = response.headers["retry-after"];
        const retry = /^\d{1,7}$/.test(retryAfter) ? ` (retry after ${retryAfter}s)` : "";
        console.warn(`OpenAI HTTP ${response.statusCode}${retry}`);
      }
      if (response.statusCode >= 300 && response.statusCode < 400) {
        response.resume();
        reject(new Error("OpenAI redirect refused."));
        return;
      }
      const chunks = [];
      response.on("data", chunk => chunks.push(chunk));
      response.on("error", reject);
      response.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    });
    const connectTimer = setTimeout(() => request.destroy(new Error("Connection timed out")), 15_000);
    request.on("socket", socket => {
      if (socket.connecting) socket.once("secureConnect", () => clearTimeout(connectTimer));
      else clearTimeout(connectTimer);
    });
    request.once("close", () => clearTimeout(connectTimer));
    request.on("error", reject);
    request.end(JSON.stringify(body));
  });
}

function messageTexts(output) {
  return output.filter(item => item?.type === "message" && Array.isArray(item.content))
    .flatMap(item => item.content)
    .filter(part => part?.type === "output_text" && typeof part.text === "string")
    .map(part => part.text);
}

module.exports = { messageTexts, requestResponse };
