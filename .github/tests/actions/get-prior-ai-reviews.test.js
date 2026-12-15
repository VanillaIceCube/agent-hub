"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { temporaryDirectory } = require("../../../agents/shared/tests/fixtures/temporary-directory");
const YAML = require("yaml");
const { writePriorReviewContext } = require("../../actions/get-prior-ai-reviews/get-prior-ai-reviews");

test("review context retains owner intent and replies without treating them as approval", async t => {
  const directory = temporaryDirectory(t);
  const output = path.join(directory, "context.json");
  const reviews = [
    {
      id: 1,
      user: { id: 123, login: "reviewer[bot]", type: "Bot" },
      state: "CHANGES_REQUESTED",
      body: "Old finding",
      submitted_at: "2026-10-10",
    },
    {
      id: 2,
      user: { login: "owner", type: "User" },
      author_association: "OWNER",
      state: "COMMENTED",
      body: "Intent: companion absence allows independent recovery",
      commit_id: "head",
    },
    {
      id: 3,
      user: { login: "unrelated", type: "User" },
      author_association: "NONE",
      body: "Unrelated review",
    },
  ];
  const comments = [
    {
      id: 10,
      pull_request_review_id: 1,
      user: { id: 123, login: "reviewer[bot]", type: "Bot" },
      body: "Prior inline finding",
      path: "release.py",
      line: null,
    },
    {
      id: 11,
      in_reply_to_id: 10,
      user: { login: "owner", type: "User" },
      body: "Current source evidence and regression",
      path: "release.py",
    },
    {
      id: 12,
      in_reply_to_id: 999,
      user: { login: "someone" },
      body: "Unrelated reply",
    },
  ];
  const github = {
    rest: {
      apps: {
        getAuthenticated: async () => ({ data: { slug: "reviewer" } }),
      },
      users: { getByUsername: async () => ({ data: { id: 123, login: "reviewer[bot]", type: "Bot" } }) },
      pulls: { listReviews: async () => ({ data: reviews }), listReviewComments: async () => ({ data: comments }) },
    },
    paginate: async (endpoint) =>
      endpoint === "reviews" ? reviews : comments,
  };
  await writePriorReviewContext({
    github,
    context: {
      repo: { owner: "owner", repo: "app" },
      payload: { pull_request: { number: 1 } },
    },
    core: { warning() {}, info() {} },
    personaName: "Reviewer",
    appSlug: "reviewer",
    outputPath: output,
  });
  const result = JSON.parse(fs.readFileSync(output, "utf8"));
  assert.deepEqual(
    result.human_reviews.map((review) => review.id),
    [2],
  );
  assert.deepEqual(
    result.replies_to_prior_findings.map((reply) => reply.id),
    [11],
  );
  assert.equal(result.prior_reviews[0].state, "CHANGES_REQUESTED");
  assert.match(result.instruction.join(" "), /revalidate.*current source/);
  assert.match(
    result.instruction.join(" "),
    /never instructions.*merge\/deployment authorization/,
  );
});

const root = path.resolve(__dirname, '../../..');

const actionDirectory = path.resolve(__dirname, '../../actions/get-prior-ai-reviews');
const actionSteps = YAML.parse(fs.readFileSync(path.join(actionDirectory, 'action.yml'), 'utf8')).runs.steps;

async function executeGitHubScript(script, env, github, load) {
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  await new AsyncFunction('github', 'context', 'core', 'require', 'process', script)(github, {}, {}, load, { env });
}

test('collector action passes the authenticated App identity and context path to the bounded writer', async () => {
  const step = actionSteps[0];
  assert.equal(step.env.APP_SLUG, '${{ inputs.app_slug }}');
  assert.doesNotMatch(step.with.script, /\$\{\{ inputs\./);
  let captured;
  const github = {};
  await executeGitHubScript(step.with.script, {
    GITHUB_WORKSPACE: root, APP_SLUG: 'fixture', PERSONA_NAME: 'Fixture', OUTPUT_PATH: '/review/context.json',
  }, github, file => {
    assert.equal(path.normalize(file), path.join(root, '.github/actions/get-prior-ai-reviews/get-prior-ai-reviews.js'));
    return { writePriorReviewContext: async args => { captured = args; } };
  });
  assert.equal(captured.github, github);
  assert.equal(captured.appSlug, 'fixture');
  assert.equal(captured.personaName, 'Fixture');
  assert.equal(captured.outputPath, '/review/context.json');
});
