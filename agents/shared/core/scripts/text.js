"use strict";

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

function sentence(value) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 2000 &&
    !/<!--|[\x00-\x08\x0b-\x1f]|\b(?:sk-|gh[pousr]_)[\w-]{8,}/.test(value);
}

module.exports = { clip, sentence };
