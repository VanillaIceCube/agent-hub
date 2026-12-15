"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { closeManagedIssue, retireAlertIssue, saveAlertIssue } = require("../../triage/scripts/alert-lifecycle");

const completed = { state: "closed", state_reason: "completed", body: "saved" };
const concurrentClose = {
  resource: "Issue", code: "custom",
  message: "This issue was closed by another request. Reload it and try again.",
};

function validationError(errors) {
  return { status: 422, response: { data: { message: "Validation Failed", errors } } };
}

test("an already completed issue with the saved note needs no patch", async () => {
  const issues = { get: async () => ({ data: completed }), update: assert.fail };
  await closeManagedIssue({ rest: { issues } }, { issue_number: 1 }, "saved");
});

test("only the known close conflicts can be recovered, after confirming the note and reason", async () => {
  const results = [
    completed, { state: "open", body: "saved" }, { ...completed, state_reason: "not_planned" },
    { ...completed, body: "other" }, null, new Error("Read denied"),
  ];
  for (const error of [validationError([]), validationError([concurrentClose])]) {
    for (const result of results) {
      let reads = 0;
      const issues = {
        async get() {
          if (++reads === 1) return { data: { state: "open" } };
          if (result instanceof Error) throw result;
          return { data: result };
        },
        async update(input) {
          assert.deepEqual(input, { issue_number: 11, state: "closed", state_reason: "completed" });
          throw error;
        },
      };
      const close = closeManagedIssue({ rest: { issues } }, { issue_number: 11 }, "saved");
      if (result === completed) await close;
      else await assert.rejects(close, actual => actual === error);
      assert.equal(reads, 2);
    }
  }
});

test("unrelated or malformed close failures propagate without a recovery read", async () => {
  const errors = [
    { status: 403 }, { status: 422 }, validationError(null), validationError([null]),
    validationError([{ field: "state", code: "invalid" }]),
    validationError([concurrentClose, { resource: "Issue", code: "invalid" }]),
    validationError([{ ...concurrentClose, resource: "PullRequest" }]),
    validationError([{ ...concurrentClose, code: "invalid" }]),
    validationError([{ ...concurrentClose, message: "Other failure" }]),
  ];
  for (const error of errors) {
    let reads = 0;
    const issues = {
      async get() {
        reads++;
        return { data: { state: "open" } };
      },
      async update() { throw error; },
    };
    const close = closeManagedIssue({ rest: { issues } }, { issue_number: 11 }, "saved");
    await assert.rejects(close, actual => actual === error);
    assert.equal(reads, 1);
  }
});

test("a failed alert assignment retry cannot silently succeed or reopen a closed issue", async () => {
  const created = {
    number: 9, node_id: "issue", updated_at: "first", state: "open", assignees: [], status: { name: "Backlog" },
  };
  const issues = {
    create: async () => ({ data: created }),
    get: async () => ({ data: { ...created, state: "closed" } }),
    update: assert.fail,
  };
  const save = () => saveAlertIssue({ rest: { issues } }, { owner: "owner", repo: "app" }, null, { title: "Fix", body: "Details" });
  await assert.rejects(save(), /Could not verify the new alert/);
  issues.get = async () => ({ data: created });
  issues.update = async () => ({ data: created });
  await assert.rejects(save(), /Could not assign the new alert/);
});

test("updating an existing alert adds the owner without replacing its assignee, type or lane", async () => {
  const repository = { owner: "owner", repo: "app" };
  const existing = { number: 9, type: "Chore", status: "Todo", assignees: [{ login: "other" }] };
  const github = { rest: { issues: {
    async update({ owner, repo, headers, ...changes }) {
      assert.deepEqual(changes, { issue_number: 9, title: "Fix", body: "Details" });
      return { data: existing };
    },
    async addAssignees({ issue_number, assignees }) {
      assert.equal(issue_number, 9);
      assert.deepEqual(assignees, ["owner"]);
      return { data: { ...existing, assignees: [...existing.assignees, { login: "owner" }] } };
    },
  } } };
  const { issue } = await saveAlertIssue(github, repository, existing, { title: "Fix", body: "Details" });
  assert.deepEqual(issue.assignees.map(user => user.login), ["other", "owner"]);
});

test("a superseded alert stays open until the replacement link is verified", async () => {
  let linked = false;
  const github = {
    rest: { issues: { update: assert.fail } },
    async graphql(query, { id }) {
      if (query.includes("addRelatesTo")) {
        linked = true;
        return {};
      }
      const nodes = linked && id === "old" ? [{ id: "new" }] : [];
      return { node: { state: "OPEN", relatesTo: { nodes, pageInfo: { hasNextPage: false } } } };
    },
  };
  const stale = { number: 1, node_id: "old" };
  const replacements = [{ number: 2, node_id: "new" }];
  const retire = retireAlertIssue(github, { owner: "owner", repo: "app" }, stale, replacements);
  await assert.rejects(retire, /Unverified sister link/);
  assert.equal(linked, true);
});
