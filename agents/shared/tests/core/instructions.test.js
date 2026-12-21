"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { instructionsFor } = require("../../core/scripts/instructions");

test("each reviewer keeps their own voice in consultations with a distinct response contract", () => {
  for (const [agent, role, voice] of [["obi-wan", "code", /Jedi mentor/],
    ["lint-eastwood", "build", /cowboy sheriff/], ["robo-cop", "security", /cyborg/]]) {
    const folder = agent + "/review";
    const review = instructionsFor(folder, "review", role);
    const consultation = instructionsFor(folder, "consultation", role, 1);
    assert.match(review, voice);
    assert.match(consultation, voice);
    assert.ok(review.includes(role + "-1"));
    assert.doesNotMatch(review, /\{\{/);
    assert.match(review, /submit-review/);
    assert.match(consultation, /followup/);
    assert.doesNotMatch(consultation, /submit-review|inspect-review/);
    assert.match(instructionsFor(folder, "consultation", role, 3), /Final round/);
  }
});

test("triage keeps the reporter factual and the cyborg on anonymous indices", () => {
  const issues = instructionsFor("clerk-kent", "issues");
  assert.match(issues, /Superman/);
  assert.match(issues, /factual searchable title/);
  const alerts = instructionsFor("robo-cop", "alerts");
  assert.match(alerts, /Murphy/);
  assert.match(alerts, /only the supplied indices/);
  assert.doesNotMatch(alerts, /Superman|APPROVE/);
});
