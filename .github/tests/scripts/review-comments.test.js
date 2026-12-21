"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { handoff, respond, humanQuestion, readMessage } = require("../../scripts/review-comments");
const { digest } = require("../../scripts/metering");
const pull = { number: 15, issue_url: "issue", head: { sha: "c".repeat(40) } };

test("an early specialist picks up a late question once and verifies its GitHub identity", async () => {
  const body = "ask " + pull.head.sha + " — Is access checked?";
  const slot = { turn: 3, kind: "ask", key: "key", role: "code", target: "security", comment: 11, digest: digest(body) };
  let polls = 0, consultations = 0, posted = 0;
  const comment = { id: 11, user: { type: "Bot" }, performed_via_github_app: { id: 4276219 },
    issue_url: "issue", created_at: "then", updated_at: "then", html_url: "question", body };
  const channel = {
    pull, turn: 3, role: "security", deadline: Date.now() + 180000, current: async () => pull,
    github: { rest: { issues: { getComment: async () => ({ data: comment }), createComment: async input => {
      posted++;
      assert.match(input.body, /auth.js/);
      return { data: { id: 12, body: input.body, performed_via_github_app: { id: 4271112 } } };
    } } } }, digest,
    meter: async action => {
      if (action === "ready" || action === "discussion") return ++polls === 1 ? { ready: 1, slots: [] } : { ready: 3, slots: [slot] };
      if (action === "consultation") {
        consultations++;
        return { granted: true };
      }
    },
  };
  const draft = { evidence: ["auth.js L42"], missing: [], findings: [] };
  const { task: evidence } = await handoff(channel, draft, async () => {});
  assert.deepEqual(evidence.questions, [{ key: slot.key, body, offer: null, history: [] }]);
  assert.equal(posted, 0);
  const plan = [{ decision: "clear", text: "auth.js L42 checks it" }];
  await respond({ ...channel, deadline: 0 }, draft, { evidence, plan });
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
  const draft = { missing: [], questions: [{ material: true, text: "Is this guarded?", to: "security" }] };
  const channel = { digest, pull, turn: 1, current: async () => pull, role: "code", deadline: 100,
    github: { rest: { issues: { createComment: async ({ body }) => ({ data: { id: 3, body, performed_via_github_app: { id: 4276219 } } }) } } },
    meter: async () => ({ ready: 1, slots: [] }) };
  await handoff(channel, draft, assert.fail);
  await respond(channel, draft, null, assert.fail);
  assert.equal(draft.missing.length, 1);
});

test("readiness and final answer polling respect the remaining review deadline", async () => {
  let clock = 0;
  const channel = { digest, turn: 1, role: "code", deadline: 170000, pull, current: async () => pull,
    meter: async () => ({ ready: 1, slots: [{ kind: "ask", role: "build", target: "security", turn: 1 }] }) };
  const sleep = async ms => { clock += ms; };
  const now = () => clock;
  await handoff(channel, { missing: [] }, sleep, now);
  assert.equal(clock, 120000);
  const draft = { questions: [{ text: "Is access checked?", to: "security", material: true }], missing: [] };
  channel.meter = async () => ({ slots: clock < 155000 ? [{ kind: "ask", key: "pending" }] : [] });
  await respond(channel, draft, null, sleep, now);
  assert.equal(clock, 155000);
  assert.equal(draft.missing.length, 1);
});

test("three concurrent reviewers follow a question through GitHub and stop after round three", async t => {
  const { control, openLedger } = require("../../scripts/review-gateway");
  const { taskFor } = require("../../scripts/reviewers");
  const db = openLedger(":memory:");
  t.after(() => db.close());
  const target = { repository: "VanillaIceCube/agent-hub", id: 1474964210, base: "a".repeat(40),
    head: pull.head.sha, pr: pull.number, run: 82, attempt: 1 };
  const deadline = Date.now() + 600000;
  const policy = { enabled: true, expires: deadline, repositories: [target.repository], modes: ["standard"], standard: {} };
  const comments = [];
  const roles = ["code", "security", "build"];
  const drafts = roles.map(() => ({ missing: [], findings: [], event: "APPROVE", evidence: ["file.js L10"] }));
  drafts[0].event = "REQUEST_CHANGES";
  drafts[0].findings = [{ id: "code-1", path: "file.js", line: 10, severity: "high",
    body: "Missing guard", evidence: "file.js L10", action: "Restore the guard" }];
  drafts[0].questions = [{ kind: "defer", findingId: "code-1", to: "security", material: true, path: "file.js", line: 10,
    text: "Is access checked?" }];
  const channels = roles.map(role => {
    const meter = (action, data = {}) => control(db, policy, role + ".82.1", role, action, data);
    meter("begin", { mode: "standard", role, started: Date.now(), target, run: 82, attempt: 1 });
    const github = { rest: { issues: {
      getComment: async ({ comment_id }) => ({ data: comments[comment_id - 1] }),
      createComment: async ({ body }) => {
        const id = comments.length + 1;
        const data = { body, id, html_url: "url/" + id, user: { type: "Bot" },
          issue_url: pull.issue_url, performed_via_github_app: { id: taskFor(role).app },
          created_at: "now", updated_at: "now" };
        comments.push(data);
        return { data };
      },
    } } };
    return { role, meter, github, pull, current: async () => pull, deadline, digest };
  });
  let ticks = 0;
  const sleep = async () => {
    assert.ok(++ticks < 100, "discussion did not converge");
    await new Promise(resolve => setImmediate(resolve));
  };
  const answers = [];
  for (const turn of [1, 2, 3]) {
    const results = await Promise.all(channels.map((channel, i) =>
      handoff({ ...channel, turn, answers: answers[i] }, drafts[i], sleep)));
    assert.ok(results.every(r => r.active === (turn < 3)));
    const index = turn % 3;
    assert.equal(results.filter(r => r.task).length, 1);
    const evidence = results[index].task;
    assert.equal(evidence.questions[0].history.length, (turn - 1) * 2);
    if (turn < 3) assert.equal(evidence.questions[0].offer.finding.id, "code-1");
    const plan = [{ decision: "clear", text: "Checked file.js at line 10." }];
    if (turn < 3) plan[0].followup = { kind: turn === 1 ? "defer" : "ask", to: roles[(index + 1) % 3],
      text: turn === 1 ? "Is the guard built?" : "Which entrypoint uses it?", material: true };
    answers.fill(null);
    const { decision } = require("../../scripts/triage-task");
    answers[index] = { evidence, plan: decision({ role: roles[index], evidence }, plan) };
  }
  await Promise.all(channels.map((channel, i) => respond(channel, drafts[i], answers[i], sleep)));
  assert.equal(comments.length, 6);
  assert.equal(drafts[0].findings[0].id, "code-1");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM slots WHERE kind='consult'").get().n, 3);
  for (const draft of drafts) {
    assert.deepEqual(draft.missing, []);
    assert.equal(draft.evidence.length, 2);
  }
});

test("an authenticated acceptance moves only the selected finding into the specialist review", async () => {
  const { taskFor } = require("../../scripts/reviewers");
  const { validate } = require("../../scripts/submit-review");
  const { nativeReview } = require("../../scripts/review-session");
  const { decision } = require("../../scripts/triage-task");
  const slots = [], comments = [];
  const channel = role => ({
    role, digest, pull, deadline: Date.now() + 600000, current: async () => pull,
    meter: async (action, data) => {
      if (action === "claim") slots.push({ ...data, role, target: data.to });
      if (action === "record") Object.assign(slots.at(-1), data);
      return { slots, ready: 3, granted: true };
    },
    github: { rest: { issues: {
      getComment: async ({ comment_id }) => ({ data: comments[comment_id - 1] }),
      createComment: async ({ body }) => {
        const id = comments.length + 1;
        const data = { id, body, issue_url: pull.issue_url, html_url: "url/" + id, user: { type: "Bot" },
          performed_via_github_app: { id: taskFor(role).app }, created_at: "now", updated_at: "now" };
        comments.push(data);
        return { data };
      },
    } } },
  });
  const a = channel("code"), b = channel("security");
  const finding = { path: "auth.js", line: 15, severity: "high", body: "Authorization gap", evidence: "auth.js L15", action: "Add guard" };
  const common = { head: pull.head.sha, summary: "Reviewed", evidence: ["auth.js L15"], actions: [], missing: [] };
  const target = { head: pull.head.sha };
  const author = validate({ ...common, event: "REQUEST_CHANGES",
    findings: [finding, { ...finding, body: "Rounding error" }],
    questions: [{ kind: "defer", findingId: "code-1", to: "security", material: true, path: "auth.js", line: 15, text: "Confirm?" }],
  }, { role: a.role, target, mode: "standard" });
  const specialist = validate({ ...structuredClone(common), event: "APPROVE", findings: [] },
    { role: b.role, target, mode: "standard", approve: true });
  await handoff({ ...a, turn: 1 }, author, assert.fail);
  const { task } = await handoff({ ...b, turn: 1 }, specialist, assert.fail);
  const plan = decision({ role: b.role, evidence: task }, [{ decision: "concern", accept: "code-1", text: "Confirmed missing guard." }]);
  await handoff({ ...b, turn: 2, answers: { evidence: task, plan } }, specialist, assert.fail);
  for (const [side, draft] of [[a, author], [b, specialist]]) await respond(side, draft, null, assert.fail);
  const first = nativeReview(author), second = nativeReview(specialist);
  assert.equal(first.event, "REQUEST_CHANGES");
  assert.equal(second.event, "REQUEST_CHANGES");
  assert.equal(second.summary, "Confirmed missing guard.");
  assert.equal(first.comments.length, 1);
  assert.equal(second.comments.length, 1);
  assert.match(first.comments[0].body, /Rounding error/);
  assert.match(second.comments[0].body, /Authorization gap/);
  assert.deepEqual(specialist.missing, []);
});
