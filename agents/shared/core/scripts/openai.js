"use strict";

function modelSettings(model, effort) {
  model = model?.trim() || "gpt-6-luna";
  effort = effort?.trim() || "medium";
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/.test(model)) throw new Error("Invalid OpenAI model ID.");
  if (!["none", "low", "medium", "high", "xhigh", "max"].includes(effort)) {
    throw new Error("Unsupported reasoning effort.");
  }
  return { model, reasoning: { effort } };
}

function messageTexts(output) {
  return output.filter(item => item?.type === "message" && Array.isArray(item.content))
    .flatMap(item => item.content)
    .filter(part => part?.type === "output_text" && typeof part.text === "string")
    .map(part => part.text);
}

module.exports = { messageTexts, modelSettings };
