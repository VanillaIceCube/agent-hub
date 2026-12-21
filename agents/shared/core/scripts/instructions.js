"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { limits } = require("./policy");

const read = (...parts) => fs.readFileSync(path.resolve(__dirname, "../../..", ...parts), "utf8").trim();
const common = name => read("shared/review/prompts", name + ".md");

// The caller selects the directory from the trusted registry, never from PR text.
function instructionsFor(directory, task, role, turn) {
  const agent = directory.split("/")[0];
  const voice = read(agent, "prompts/persona.md");
  const parts = [voice, read("shared/core/prompts/voice.md")];
  if (task === "review") {
    parts.push(read(directory, "prompts/review.md"), common("review")
      .replaceAll("{{role}}", role).replace("{{questions}}", limits.questions).replace("{{rounds}}", limits.rounds),
      common("thread-rules"), common("gateway-rules"));
  } else if (task === "consultation") {
    parts.push(common("consultation").replace("{{role}}", role).replace("{{followup}}",
      turn < limits.rounds ? common("followup") : common("final-round")));
  } else if (task === "issues" || task === "alerts") {
    parts.push(read(agent, "triage/prompts/system.md"));
    if (task === "alerts") parts.push(read(agent, "triage/prompts/prompt.md"));
  } else throw new Error("Unknown agent task");
  return parts.join("\n\n");
}

module.exports = { instructionsFor };
