"use strict";

const fs = require("node:fs");
const { tool } = require("@openai/agents");
const { z } = require("zod");
const { offset, page } = require("../scripts/tool-page");

function evidenceTool(index, reads = new Set()) {
  const evidence = new Set(["evidence.json", index.security.file]);
  const runs = Array.isArray(index.runs) ? index.runs : [];
  for (const run of runs) {
    for (const items of [run.jobs, run.artifacts]) {
      if (!Array.isArray(items)) continue;
      for (const item of items) if (item.file) evidence.add(item.file);
    }
  }

  return tool({
    name: "read_evidence",
    description: "Read evidence.json first with section null. Select a top-level section to skip directly to its data. For indexed jobs, security reports and artifacts use section null.",
    parameters: z.object({ file: z.string(), section: z.enum(Object.keys(index)).nullable(), offset }),
    errorFunction: () => "Evidence unavailable.",
    execute({ file, section, offset }) {
      if (!evidence.has(file) || !/^(?:evidence\.json|evidence\/(?:security|(?:job|artifact)-\d+)\.json)$/.test(file)) {
        return { status: "not indexed" };
      }
      if (section !== null) {
        if (file !== "evidence.json") return { status: "sections require evidence.json" };
        return page(JSON.stringify(index[section], null, 2), offset);
      }
      const result = page(fs.readFileSync(file, "utf8"), offset);
      if (file === "evidence.json" && offset === 0 && result.text) reads.add("index");
      return result;
    },
  });
}

module.exports = { evidenceTool };
