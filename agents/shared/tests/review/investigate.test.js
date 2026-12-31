"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { investigate: reviewWithOpenCode, failureMessage } = require("../../review/scripts/investigate");
const { reviewWorkspace } = require("../fixtures/review-workspace");
const obi = require("../../../obi-wan/review/scripts/reviewer");
const { forReviewer, approval: base, changeRequest: change, finding } = require("../fixtures/review");
const { response, message, call, simulateOpenCode } = require("../fixtures/responses");
const { gitTools } = require("../../core/tools/git");

const approval = forReviewer(obi, base);
const changeRequest = forReviewer(obi, change);

function investigate(input, fetch) {
  return reviewWithOpenCode(input, { fetch, run: simulateOpenCode });
}

test("a workspace cannot submit a verdict, access a provider file or start a review without MCP", async t => {
  const input = { role: "obi-wan", reviewer: obi, apiKey: "fixture", instructions: "Review the fixture.", index: reviewWorkspace(t) };
  const run = body => reviewWithOpenCode(input, {
    fetch: assert.fail,
    run: async (_, handle) => handle("/v1/responses", JSON.stringify(body)),
  });
  await assert.rejects(run({ input: [{ type: "item_reference", id: "foreign" }] }), /Unexpected OpenCode input/);
  await assert.rejects(run({ input: [{ type: "message", content: [{ type: "input_file", file_id: "foreign" }] }] }),
    /Unexpected OpenCode input/);
  await assert.rejects(run({ input: [], tools: [] }), /OpenCode tools unavailable/);
  await assert.rejects(reviewWithOpenCode(input, { run: async () => approval, fetch: assert.fail }), /Incomplete model response/);
});

test("failed requests never leak provider errors or retry denied requests", async t => {
  const input = { role: "obi-wan", reviewer: obi, apiKey: "fixture", instructions: "Review the fixture.", index: reviewWorkspace(t) };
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
  await assert.rejects(investigate(input, async () => response(message("private invalid JSON"))),
    error => failureMessage(error) === "The model returned a verdict that failed review validation.");
  const answer = message(JSON.stringify(approval));
  await assert.rejects(investigate(input, async () => response(answer, "incomplete")), /incomplete/i);
  await assert.rejects(investigate(input, async () => response(answer)), /Missing review evidence/);
});

test("an incomplete response retains its usage and missing token counts stay unknown", async t => {
  const input = { role: "obi-wan", reviewer: obi, apiKey: "fixture", instructions: "Review the fixture.", index: reviewWorkspace(t) };
  const log = t.mock.method(console, "log", () => {});
  const answer = message(JSON.stringify({ ...approval, verdict: "INCOMPLETE" }));
  await assert.rejects(investigate(input, async () => response(answer, "incomplete")),
    error => failureMessage(error) === "The review ended without a complete model response.");
  const result = await investigate(input, async () => response(answer, "completed", null));
  assert.equal(JSON.parse(result).verdict, "INCOMPLETE");
  const [partial, unknown] = log.mock.calls.map(entry => JSON.parse(entry.arguments[1]));
  assert.equal(partial.inputTokens, 101);
  assert.equal(partial.outputTokens, 15);
  assert.equal(unknown.inputTokens, null);
  assert.equal(unknown.outputTokens, null);
  assert.equal(unknown.cachedInputTokens, null);
});

test("a lost evidence page blocks the next model request even with a matching call ID", async t => {
  const input = { role: "obi-wan", reviewer: obi, apiKey: "fixture", instructions: "Review the fixture.", index: reviewWorkspace(t) };
  for (const lost of ["read_evidence", "get_diff"]) {
    const steps = [
      call("read_evidence", { file: "evidence.json", section: null, offset: 0 }),
      call("get_diff", { view: "patch", path: null, offset: 0 }),
      message(JSON.stringify(approval)),
    ];
    const run = (options, handle) => simulateOpenCode(options, async (route, body) => {
      const reply = await handle(route, body);
      if (route !== "/mcp" || JSON.parse(body).params?.name !== lost) return reply;
      return Response.json({ result: { isError: true, content: [{ type: "text", text: "Tool timed out." }] } });
    });
    await assert.rejects(reviewWithOpenCode(input, { run, fetch: async () => response(steps.shift()) }),
      /Undelivered evidence page/);
    assert.equal(steps.length, lost === "read_evidence" ? 2 : 1);
  }
});

test("the last turn can deliver a verdict and an exhausted run still reports usage", async t => {
  const index = reviewWorkspace(t);
  const input = { role: "lint-eastwood", reviewer: require("../../../lint-eastwood/review/scripts/reviewer"), apiKey: "fixture", instructions: "Review the fixture.", index };
  const log = t.mock.method(console, "log", () => {});
  const review = finalTurn => {
    let turn = 0;
    return investigate(input, async () => {
      turn++;
      if (turn === finalTurn) return response(message(JSON.stringify(base)));
      if (turn === 2) return response(call("get_diff", { view: "patch", path: null, offset: 0 }));
      return response(call("read_evidence", { file: "evidence.json", section: null, offset: 0 }, "read_" + turn));
    });
  };
  assert.equal(JSON.parse(await review(48)).verdict, "APPROVE");
  await assert.rejects(review(49), error => failureMessage(error) === "Reviewer reached the turn limit.");
  const usage = log.mock.calls.map(entry => JSON.parse(entry.arguments[1]));
  assert.deepEqual(usage.map(run => run.requests), [48, 48]);
  assert.deepEqual(usage[1].calls, { get_diff: 1, read_evidence: 47, search_web: 0, shell: 0, patch: 0 });
  assert.equal(usage[1].inputTokens, 48 * 101);
  assert.equal(usage[1].cachedInputTokens, 0);
  assert.equal(usage[1].outputTokens, 48 * 15);
  assert.equal(usage[1].completePatch, true);
});

test("only an isolated request can use hosted search and its result returns to the reviewer", async t => {
  const log = t.mock.method(console, "log", () => {});
  const input = { role: "obi-wan", reviewer: obi, apiKey: "fixture", model: "fixture-model", reasoningEffort: "high",
    instructions: "PRIVATE fixture", index: reviewWorkspace(t) };
  const requests = [];
  await investigate(input, async (url, options) => {
    requests.push(JSON.parse(options.body));
    if (requests.length === 1) return response(call("search_web", { query: "DuckDB release notes" }));
    if (requests.length === 2) return Response.json({ object: "response", status: "completed", output: [message("Public documentation")] });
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
  const usage = JSON.parse(log.mock.calls.find(entry => entry.arguments[0] === "Review usage").arguments[1]);
  assert.equal(usage.requests, 2);
  assert.equal(usage.calls.search_web, 1);
  assert.equal(usage.inputTokens, 202);
});

test("a fragment cannot clear a review, but a verified defect can be reported before all files are read", async t => {
  const index = reviewWorkspace(t, { "app.js": "changed\n", "other.js": "other\n" });
  const input = { role: "obi-wan", reviewer: obi, apiKey: "fixture", instructions: "Review the fixture.", index };
  const patch = { view: "patch", path: "app.js", offset: 0 };
  const diff = gitTools(index).find(tool => tool.name === "get_diff");
  const { text } = diff.execute(patch);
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

test("a changelog-only change request needs full coverage before it can become a passing review", async t => {
  const index = reviewWorkspace(t, { "app.js": "changed\n", "other.js": "other\n" });
  const reviewer = require("../../../clerk-kent/review/scripts/reviewer");
  const input = { role: "clerk-kent", reviewer, apiKey: "fixture", instructions: "Review the fixture.", index };
  const review = forReviewer(reviewer);
  review.verdict = "REQUEST_CHANGES";
  review.checks[3] = { status: "failed", detail: "Missing changelog." };
  review.findings = [{ ...finding, path: null, line: null, check: 4, changelog: { kind: "missing", evidence: null } }];
  const partial = () => {
    const turns = [
      call("read_evidence", { file: "evidence.json", section: null, offset: 0 }),
      call("get_diff", { view: "patch", path: "app.js", offset: 0 }),
      message(JSON.stringify(review)),
    ];
    return investigate(input, async () => response(turns.shift()));
  };
  await assert.rejects(partial(), /Incomplete patch coverage/);
  review.checks[0] = { status: "failed", detail: "Requirement unmet." };
  review.findings.push({ ...finding, changelog: null });
  assert.equal(JSON.parse(await partial()).verdict, "REQUEST_CHANGES");
});
