"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { assess } = require("../../review/scripts/reviewer");

test("a major upgrade needs a complete repository-specific recommendation with usable sources", () => {
  const brief = {
    dependency: "example", upgrade_story: "The old API was removed.",
    repository_impact: "Two callers use it.", recommendation: "Migrate both callers.",
    sources: ["https://example.org/release", "https://user:pass@example.org/private"],
  };
  const review = () => assess({ major_upgrade_brief: brief }, { requireMajorUpgradeBrief: true });
  assert.match(review().details.join("\n"), /Two callers use it/);
  assert.doesNotMatch(review().details.join("\n"), /private/);
  brief.sources.shift();
  assert.match(review().unavailable, /missing sources/);
  assert.deepEqual(assess({}, { requireMajorUpgradeBrief: false }), {});
});
