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

test("dependency gates follow the caller and major upgrades require release evidence", () => {
  const { prerequisites, required } = require("../../review/scripts/reviewer");
  assert.deepEqual(prerequisites("agent-hub"), []);
  assert.deepEqual(prerequisites("notoli"), ["dependency_vulnerability_result", "dependency_malware_result"]);
  assert.throws(() => required({}, { MAJOR: "true" }), /release evidence/);
  assert.deepEqual(required({ dependencies: [], "upstream-major-upgrade-evidence": {} }, { MAJOR: "true" }),
    ["dependencies", "upstream-major-upgrade-evidence"]);
});
