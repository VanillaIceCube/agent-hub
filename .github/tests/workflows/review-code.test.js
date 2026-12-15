"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const YAML = require("yaml");
const { temporaryDirectory } = require("../../../agents/shared/tests/fixtures/temporary-directory");
const { writeUpstreamMajorUpgradeEvidence } = require("../../../agents/obi-wan/review/scripts/get-major-upgrade-evidence");

test("passes evaluated per-dependency metadata intact through the workflow collector", async (t) => {
  const root = temporaryDirectory(t);
  const workflow = YAML.parse(fs.readFileSync(path.join(__dirname, "../../workflows/review-code.yml"), "utf8"));
  const { steps } = workflow.jobs.review;
  const collector = steps.find(step => step.name === "Get major-upgrade evidence");
  const request = steps.find(step => step.id === "openai");
  assert.match(collector.with.script, /get-major-upgrade-evidence\.js/);
  assert.equal(collector.if, "steps.dependabot-metadata.outputs.update-type == 'version-update:semver-major'");
  assert.equal(request.with.enable_web_search, "${{ " + collector.if + " }}");
  assert.equal(collector.env.UPDATED_DEPENDENCIES_JSON, "${{ steps.dependabot-metadata.outputs.updated-dependencies-json }}");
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
