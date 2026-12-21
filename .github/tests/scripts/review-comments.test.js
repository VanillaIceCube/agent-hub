"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { publishRound, handoff, respond, humanQuestion, readMessage, discussion, reply } = require("../../scripts/review-comments");
const { taskFor } = require("../../scripts/reviewers");
const pull = { number: 15, issue_url: "issue", head: { sha: "c".repeat(40) } };

function channelFor(role, comments) {
  return { role, pull, run: 82, attempt: 1, current: async () => pull, deadline: Date.now() + 600000,
    github: { rest: { issues: {
      listComments: async () => ({ data: comments }),
      getComment: async ({ comment_id }) => ({ data: comments[comment_id - 1] }),
      createComment: async ({ body }) => {
        const id = comments.length + 1;
        const data = { id, body, issue_url: pull.issue_url, html_url: "url/" + id, user: { type: "Bot" },
          performed_via_github_app: { id: taskFor(role).app }, created_at: "now", updated_at: "now" };
        comments.push(data);
        return { data };
      },
    } } },
  };
}

const question = { kind: "ask", to: "security", material: true, path: "auth.js", line: 42, text: "Is access checked?" };

test("only original App comments on this head and attempt can trigger a consultation", async () => {
  const comments = [];
  const author = { ...channelFor("code", comments), turn: 1 };
  const receiver = { ...channelFor("security", comments), turn: 1 };
  const draft = { missing: [], questions: [question] };
  await publishRound(author, draft);
  await assert.rejects(publishRound({ ...author, attempt: 2 }, draft), /Duplicate/);
  assert.equal((await handoff({ ...receiver, attempt: 2 }, draft)).task, undefined);
  const [slot] = await discussion(receiver);
  assert.equal((await handoff(receiver, draft)).task.questions.length, 1);
  assert.equal(comments.length, 1);
  for (const change of [{ body: "edited" }, { updated_at: "later" }, { issue_url: "foreign" },
    { user: { type: "User" } }, { performed_via_github_app: { id: 1 } }]) {
    const original = { ...comments[0] };
    Object.assign(comments[0], change);
    await assert.rejects(readMessage(receiver, slot));
    Object.assign(comments[0], original);
  }
});

test("the head-wide cap prevents questions from multiplying across retries", async () => {
  const comments = [];
  const channel = { ...channelFor("code", comments), turn: 1 };
  const draft = { missing: [], questions: Array.from({ length: 10 }, (_, i) => ({ ...question, line: i + 1 })) };
  await publishRound(channel, draft);
  await assert.rejects(publishRound({ ...channel, attempt: 2 }, { ...draft, questions: [question] }), /limit/);
  assert.equal(comments.length, 10);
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

test("missing material answers block approval after a bounded wait", async () => {
  const channel = { ...channelFor("code", []), turn: 1, deadline: 170000 };
  const draft = { questions: [question], missing: [] };
  await publishRound(channel, draft);
  let clock = 80000;
  await respond(channel, draft, null, async ms => { clock += ms; }, () => clock);
  assert.equal(clock, 155000);
  assert.equal(draft.missing.length, 1);
});

test("three reviewers follow a question through GitHub and stop after round three", async () => {
  const comments = [];
  const roles = ["code", "security", "build"];
  const drafts = roles.map(() => ({ missing: [], findings: [], event: "APPROVE", evidence: ["file.js L10"] }));
  drafts[0].event = "REQUEST_CHANGES";
  drafts[0].findings = [{ id: "code-1", path: "file.js", line: 10, severity: "high",
    body: "Missing guard", evidence: "file.js L10", action: "Restore the guard" }];
  drafts[0].questions = [{ kind: "defer", findingId: "code-1", to: "security", material: true, path: "file.js", line: 10,
    text: "Is access checked?" }];
  const channels = roles.map(role => channelFor(role, comments));
  let ticks = 0;
  const sleep = async () => {
    assert.ok(++ticks < 100, "discussion did not converge");
    await new Promise(resolve => setImmediate(resolve));
  };
  const answers = [];
  for (const turn of [1, 2, 3]) {
    for (const [i, channel] of channels.entries()) {
      await publishRound({ ...channel, turn, answers: answers[i] }, drafts[i]);
    }
    const results = await Promise.all(channels.map((channel, i) => handoff({ ...channel, turn }, drafts[i])));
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
  for (const draft of drafts) {
    assert.deepEqual(draft.missing, []);
    assert.equal(draft.evidence.length, 2);
  }
});

test("an authenticated acceptance moves only the selected finding into the specialist review", async () => {
  const { validate } = require("../../scripts/submit-review");
  const { nativeReview } = require("../../scripts/review-session");
  const { decision } = require("../../scripts/triage-task");
  const comments = [];
  const a = channelFor("code", comments), b = channelFor("security", comments);
  const finding = { path: "auth.js", line: 15, severity: "high", body: "Authorization gap", evidence: "auth.js L15", action: "Add guard" };
  const common = { head: pull.head.sha, summary: "Reviewed", evidence: ["auth.js L15"], actions: [], missing: [] };
  const target = { head: pull.head.sha };
  const author = validate({ ...common, event: "REQUEST_CHANGES",
    findings: [finding, { ...finding, body: "Rounding error" }],
    questions: [{ kind: "defer", findingId: "code-1", to: "security", material: true, path: "auth.js", line: 15, text: "Confirm?" }],
  }, { role: a.role, target, mode: "standard" });
  const specialist = validate({ ...structuredClone(common), event: "APPROVE", findings: [] },
    { role: b.role, target, mode: "standard", approve: true });
  await publishRound({ ...a, turn: 1 }, author);
  const { task } = await handoff({ ...b, turn: 1 }, specialist);
  const plan = decision({ role: b.role, evidence: task }, [{ decision: "concern", accept: "code-1", text: "Confirmed missing guard." }]);
  await publishRound({ ...b, turn: 2, answers: { evidence: task, plan } }, specialist);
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

test("a manual answer is not repeated on the same head, including a later attempt", async () => {
  const comments = [];
  const channel = channelFor("code", comments);
  const human = { id: 3, user: { id: 1, type: "User", login: "owner" }, author_association: "OWNER",
    created_at: "now", updated_at: "now", html_url: "question", issue_url: pull.issue_url, body: "/code Why?" };
  const { rest } = channel.github;
  rest.issues.getComment = async () => ({ data: human });
  rest.pulls = { listReviewComments: async () => ({ data: [] }) };
  rest.repos = { getCollaboratorPermissionLevel: async () => ({ data: { permission: "write" } }) };
  const expected = await humanQuestion(channel.github, {}, pull, "comment-3", "code");
  const draft = { summary: "Confirmed", evidence: ["auth.js L42"] };
  await reply(channel, expected, draft);
  await assert.rejects(reply({ ...channel, attempt: 2 }, expected, draft), /Duplicate reply/);
  assert.equal(comments.length, 1);
});

test("a reviewer cannot defer a finding back to its author", async () => {
  const comments = [];
  const author = channelFor("code", comments), specialist = channelFor("security", comments);
  const finding = { id: "code-1", severity: "high", path: question.path, line: question.line,
    body: "Missing permission", evidence: "auth.js L42", action: "Restore the guard." };
  const draft = { event: "REQUEST_CHANGES", missing: [], findings: [finding],
    questions: [{ ...question, kind: "defer", findingId: finding.id }] };
  await publishRound({ ...author, turn: 1 }, draft);
  const { task } = await handoff({ ...specialist, turn: 1 }, { missing: [] });
  const plan = [{ decision: "unknown", text: "Needs verification.",
    followup: { kind: "defer", to: "code", material: true, text: "Please take it back?" } }];
  await assert.rejects(publishRound({ ...specialist, turn: 2, answers: { evidence: task, plan } }, draft), /Circular/);
  assert.equal(comments.length, 2);
});
