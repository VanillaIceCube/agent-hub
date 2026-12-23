"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { assess } = require("../../review/scripts/reviewer");

test("a major upgrade needs a complete repository-specific recommendation with usable sources", () => {
  const brief = {
    dependency: "example", upgrade_story: "The old API was removed.",
    repository_impact: "Two callers use it.", recommendation: "Migrate both callers.",
    sources: ["https://example.org/release", "https://user:pass@example.org/private"],
  };
  const review = () => assess({ major_upgrade_brief: brief }, { requireMajorUpgradeBrief: true });
  const details = Object.fromEntries(review().details);
  assert.equal(details["Repository impact"], "Two callers use it.");
  assert.equal(details.Sources, "https://example.org/release");
  brief.sources.shift();
  assert.match(review().unavailable, /missing sources/);
  assert.deepEqual(assess({}, { requireMajorUpgradeBrief: false }), {});
});

test("Obi-Wan requests a sourced recommendation on major upgrades", () => {
  const prompt = fs.readFileSync(path.join(__dirname, "../../review/prompts/prompt.md"), "utf8");
  assert.match(prompt, /Do not merely summarize release-note headings/);
  assert.match(prompt, /"upgrade_story"/);
  assert.match(prompt, /"repository_impact"/);
  assert.match(prompt, /"recommendation"/);
  assert.match(prompt, /"sources"/);
});
