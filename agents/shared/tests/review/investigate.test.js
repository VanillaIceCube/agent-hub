"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { investigate, failureMessage } = require("../../review/scripts/investigate");
const { reviewWorkspace } = require("../fixtures/review-workspace");
const { response, message } = require("../fixtures/responses");

test("failed requests never leak provider errors or retry denied requests", async t => {
  const input = { role: "obi-wan", apiKey: "fixture", instructions: "Review the fixture.", index: reviewWorkspace(t) };
  await assert.rejects(investigate({ ...input, apiKey: "" }), /Missing reviewer key/);
  for (const status of [403, 429]) {
    let requests = 0;
    await assert.rejects(investigate(input, async () => {
      requests++;
      return Response.json({ error: { message: "private error" } }, { status });
    }), error => failureMessage(error) === "OpenAI request failed with HTTP " + status + ".");
    assert.equal(requests, 1);
  }
  await assert.rejects(investigate(input, async () => response(message("invalid JSON"))));
  const answer = message(JSON.stringify({ verdict: "APPROVE", summary: "OK", findings: [], major_upgrade_brief: null }));
  await assert.rejects(investigate(input, async () => response(answer, "incomplete")), /incomplete/i);
  await assert.rejects(investigate(input, async () => response(answer)), /Missing review evidence/);
});
