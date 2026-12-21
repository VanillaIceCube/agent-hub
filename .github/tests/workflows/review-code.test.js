"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const YAML = require("yaml");

test("obi-wan uses the shared investigation and publishes under its own identity", () => {
  const flow = YAML.parse(fs.readFileSync(path.join(__dirname, "../../workflows/review-code.yml"), "utf8"));
  const { investigate, review } = flow.jobs;
  assert.equal(flow.name, "Review · Code · Obi-Wan");
  assert.equal(investigate.name, "Investigate with Obi-Wan Code-nobi");
  const run = investigate.steps.at(-1);
  const deliver = review.steps.at(-1);
  assert.equal(run.with.reviewer, "obi-wan");
  assert.equal(deliver.with.reviewer, run.with.reviewer);
  assert.equal(run.with.model_key, "${{ secrets.OBI_WAN_OPENAI_API_KEY }}");
  assert.equal(deliver.with.app_id, "${{ vars.OBI_WAN_CODE_NOBI_APP_ID }}");
  assert.equal(deliver.with.private_key, "${{ inputs.publish && secrets.OBI_WAN_CODE_NOBI_PRIVATE_KEY || '' }}");
  assert.equal(flow.permissions["security-events"], undefined);
  assert.equal(review.name, "Obi-Wan Code-nobi code review");
});

const { temporaryDirectory } = require("../../../agents/shared/tests/fixtures/temporary-directory");
const { writeUpstreamMajorUpgradeEvidence } = require("../../../agents/obi-wan/review/scripts/get-major-upgrade-evidence");

test("passes evaluated per-dependency metadata intact through the workflow collector", async (t) => {
  const root = temporaryDirectory(t);
  const workflow = YAML.parse(fs.readFileSync(path.join(__dirname, "../../workflows/review-code.yml"), "utf8"));
  const { steps } = workflow.jobs.investigate;
  const metadataStep = steps.find(step => step.id === "dependabot-metadata");
  assert.equal(metadataStep.if, "github.event.pull_request.user.login == 'dependabot[bot]'");
  assert.match(steps.at(-1).with.upgrade, /version-update:semver-major.*updated-dependencies-json/);
  assert.equal(workflow.jobs.review.steps.at(-1).with.major, "${{ needs.investigate.outputs.major }}");
  // Captured from the pinned v3.1.0 dist/index.js with a mocked GitHub
  // listCommits response for a signed two-dependency Actions update.
  const metadata = fs.readFileSync(path.join(__dirname, "../fixtures/dependabot-grouped-updates.json"), "utf8");
  const requests = [];
  await writeUpstreamMajorUpgradeEvidence({
    context: { repo: { repo: "fixture" } },
    fetchResponse: async () => assert.fail("Unexpected registry request"),
    github: {
      rest: { repos: { getReleaseByTag: async ({ owner, repo, tag }) => {
        requests.push([owner, repo, tag]);
        if (tag === "v7.0.0") return { data: { tag_name: tag } };
        throw Object.assign(new Error("not found"), { status: 404 });
      } } },
    },
  }, { UPDATED_DEPENDENCIES_JSON: metadata, RUNNER_TEMP: root });
  const evidence = JSON.parse(fs.readFileSync(path.join(root, "upstream-major-upgrade-evidence.json"), "utf8"));
  assert.deepEqual(evidence.dependencies.map(({ previous_version, new_version }) => [previous_version, new_version]),
    [["1.0.0", "1.1.0"], ["6", "7"]]);
  assert.deepEqual(requests, ["7", "v7", "7.0.0", "v7.0.0"].map((tag) => ["example", "later", tag]));
  assert.equal(evidence.release_sources[0].tag, "v7.0.0");
  assert.deepEqual(evidence.retrieval_notes, []);
});
