"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { handoff, respond, humanQuestion, readMessage } = require("../../scripts/review-comments");
const { digest } = require("../../scripts/metering");
const pull = { number: 15, issue_url: "issue", head: { sha: "c".repeat(40) } };

test("an early specialist picks up a late question once and verifies its GitHub identity", async () => {
  const body = "ask " + pull.head.sha + " — Is access checked?";
  const slot = { kind: "ask", key: "key", role: "code", target: "security", comment: 11, digest: digest(body) };
  let polls = 0, consultations = 0, posted = 0;
  const comment = { id: 11, user: { type: "Bot" }, performed_via_github_app: { id: 4276219 },
    issue_url: "issue", created_at: "then", updated_at: "then", html_url: "question", body };
  const channel = {
    pull, role: "security", deadline: Date.now() + 180000, current: async () => pull,
    github: { rest: { issues: { getComment: async () => ({ data: comment }), createComment: async input => {
      posted++;
      assert.match(input.body, /auth.js/);
      return { data: { id: 12, body: input.body, performed_via_github_app: { id: 4271112 } } };
    } } } }, digest,
    meter: async action => {
      if (action === "ready") return ++polls === 1 ? { ready: 1, slots: [] } : { ready: 3, slots: [slot] };
      if (action === "consultation") {
        consultations++;
        return { granted: true };
      }
    },
  };
  const draft = { evidence: ["auth.js L42"], missing: [], findings: [] };
  const evidence = await handoff(channel, draft, async () => {});
  assert.deepEqual(evidence.questions, [body]);
  assert.equal(posted, 0);
  const plan = [{ decision: "clear", text: "auth.js L42 checks it" }];
  await respond(channel, draft, { evidence, plan });
  assert.equal(consultations, 1);
  assert.equal(posted, 1);
  assert.ok(polls >= 3);
  for (const change of [{ body: "edited" }, { updated_at: "later" }, { issue_url: "foreign" }, { user: { type: "User" } }]) {
    const before = { ...comment };
    Object.assign(comment, change);
    await assert.rejects(readMessage(channel, slot));
    Object.assign(comment, before);
  }
});

test("explicit human questions require live permission, original text and target PR", async () => {
  const human = { id: 3, user: { id: 1, type: "User", login: "owner" }, issue_url: "issue", author_association: "OWNER",
    created_at: "then", updated_at: "then", body: "/code Is this required?" };
  let data;
  const github = { rest: { issues: { getComment: async () => ({ data }) },
    repos: { getCollaboratorPermissionLevel: async () => ({ data: { permission: "write" } }) } } };
  const ask = () => humanQuestion(github, {}, pull, "comment-3", "code");
  data = human;
  assert.equal((await ask()).text, human.body);
  for (const change of [{ updated_at: "later" }, { issue_url: "other" }, { body: "> " + human.body }, { user: { type: "Bot" } }]) {
    data = { ...human, ...change };
    await assert.rejects(ask());
  }
});

test("missing specialist withholds a material decision and never starts a fresh review", async () => {
  const draft = { missing: [], question: { material: true, text: "Is this guarded?", to: "security" } };
  const channel = { digest, pull, current: async () => pull, role: "code", deadline: 100,
    github: { rest: { issues: { createComment: async ({ body }) => ({ data: { id: 3, body, performed_via_github_app: { id: 4276219 } } }) } } },
    meter: async () => ({ ready: 1, slots: [] }) };
  await handoff(channel, draft, assert.fail);
  await respond(channel, draft, null, assert.fail);
  assert.equal(draft.missing.length, 1);
});

test("readiness and answer polling share at most two minutes of wait time", async () => {
  let clock = 0;
  const channel = { digest, role: "code", deadline: 600000, pull, current: async () => pull,
    meter: async () => ({ ready: 1, slots: [] }) };
  const sleep = async ms => { clock += ms; };
  const now = () => clock;
  await handoff(channel, { missing: [] }, sleep, now);
  assert.equal(clock, 45000);
  const draft = { question: { text: "Is access checked?", to: "security", material: true }, missing: [] };
  await respond(channel, draft, null, sleep, now);
  assert.equal(clock, 120000);
  assert.equal(draft.missing.length, 1);
});
