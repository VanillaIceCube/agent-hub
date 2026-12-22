"use strict";

const fs = require("node:fs");
const path = require("node:path");

function readPrompts(agent, responsibility, repository) {
  if (!/^[a-z]+(?:-[a-z]+)*$/.test(agent) || !["review", "triage"].includes(responsibility)) {
    throw new Error("Invalid agent or responsibility");
  }
  const root = path.resolve(__dirname, "../../..", agent);
  function read(file) {
    const text = fs.readFileSync(path.join(root, file), "utf8").trim();
    if (!text) throw new Error("Empty prompt for " + agent);
    if (text.includes("{repository}") && !repository) throw new Error("Missing repository for " + agent);
    return text.replaceAll("{repository}", repository);
  }
  return { system: read("system.md"), task: read(responsibility + "/prompts/prompt.md") };
}

module.exports = { readPrompts };
