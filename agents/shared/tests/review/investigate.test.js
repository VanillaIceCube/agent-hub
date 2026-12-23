"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { investigate, failureMessage } = require("../../review/scripts/investigate");
const { reviewWorkspace } = require("../fixtures/review-workspace");
const { approval, changeRequest, finding } = require("../fixtures/review");
const { response, message, call } = require("../fixtures/responses");
const { gitTools } = require("../../core/tools/git");
const { RunContext } = require("@openai/agents");

test("failed requests never leak provider errors or retry denied requests", async t => {
  const input = { role: "obi-wan", apiKey: "fixture", instructions: "Review the fixture.", index: reviewWorkspace(t) };
  await assert.rejects(investigate({ ...input, apiKey: "" }), /Missing reviewer key/);
  await assert.rejects(investigate({ ...input, model: "bad model" }, assert.fail),
    error => failureMessage(error) === "Check AGENT_HUB_PR_REVIEW_MODEL.");
  await assert.rejects(investigate({ ...input, reasoningEffort: "bad" }, assert.fail),
    error => failureMessage(error) === "Check AGENT_HUB_PR_REVIEW_REASONING_EFFORT.");
  for (const status of [403, 429]) {
    let requests = 0;
    await assert.rejects(investigate(input, async () => {
      requests++;
      return Response.json({ error: { message: "private error" } }, { status });
    }), error => failureMessage(error) === "OpenAI request failed with HTTP " + status + ".");
    assert.equal(requests, 1);
  }
  await assert.rejects(investigate(input, async () => response(message("invalid JSON"))));
  const answer = message(JSON.stringify(approval));
  await assert.rejects(investigate(input, async () => response(answer, "incomplete")), /incomplete/i);
  await assert.rejects(investigate(input, async () => response(answer)), /Missing review evidence/);
});

test("only an isolated request can use hosted search and its result returns to the reviewer", async t => {
  const input = { role: "obi-wan", apiKey: "fixture", model: "fixture-model", reasoningEffort: "high",
    instructions: "PRIVATE fixture", index: reviewWorkspace(t) };
  const requests = [];
  await investigate(input, async (url, options) => {
    requests.push(JSON.parse(options.body));
    if (requests.length === 1) return response(call("search_web", { query: "DuckDB release notes" }));
    if (requests.length === 2) return response(message("Public documentation"));
    return response(message(JSON.stringify({ ...approval, verdict: "INCOMPLETE" })));
  });
  assert.equal(requests.length, 3);
  for (const request of requests) {
    assert.equal(request.model, "fixture-model");
    assert.equal(request.reasoning.effort, "high");
  }
  assert.ok(requests[0].tools.every(tool => tool.type === "function"));
  assert.equal(requests[1].tools[0].type, "web_search");
  assert.doesNotMatch(JSON.stringify(requests[1]), /PRIVATE|evidence\.json|previous_response_id/);
  assert.match(JSON.stringify(requests[2].input), /Public documentation/);
});

test("a fragment cannot clear a review, but a verified defect can be reported before all files are read", async t => {
  const index = reviewWorkspace(t, { "app.js": "changed\n", "other.js": "other\n" });
  const input = { role: "obi-wan", apiKey: "fixture", instructions: "Review the fixture.", index };
  const patch = { view: "patch", path: "app.js", offset: 0 };
  const diff = gitTools(index).find(tool => tool.name === "get_diff");
  const { text } = await diff.invoke(new RunContext({}), JSON.stringify(patch));
  const run = (verdict, pages) => {
    const review = verdict === "REQUEST_CHANGES" ? { ...changeRequest, findings: [{ ...finding, path: "app.js", line: 1 }] } :
      { ...approval, verdict, general_suggestion: verdict === "COMMENT" ? "Add a usage example." : null };
    const turns = [
      call("read_evidence", { file: "evidence.json", section: null, offset: 0 }),
      ...pages.map((args, i) => call("get_diff", args, "patch_" + i)),
      message(JSON.stringify(review)),
    ];
    return investigate(input, async () => response(turns.shift()));
  };
  await assert.rejects(run("APPROVE", [{ ...patch, offset: text.length - 2 }]), /Missing review evidence/);
  for (const verdict of ["APPROVE", "COMMENT"]) {
    await assert.rejects(run(verdict, [patch]), /Incomplete patch coverage/);
  }
  assert.equal(JSON.parse(await run("REQUEST_CHANGES", [patch])).verdict, "REQUEST_CHANGES");
  assert.equal(JSON.parse(await run("APPROVE", [patch, { ...patch, path: "other.js" }])).verdict, "APPROVE");
});
