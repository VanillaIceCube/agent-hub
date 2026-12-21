"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { renderReviewBody: render } = require("../../../agents/shared/review/scripts/verdict");
const { reviewerFor } = require("../../scripts/reviewers");
const { deliver, publishAiReview: publish } = require("../../actions/publish-ai-review/publish-ai-review");
const reviewBodies = require("../fixtures/ai-review-bodies.json");

function publishAiReview(args) {
  return publish({ appSlug: "obi-wan-code-nobi-reviewer", deadline: Date.now() + 60000, ...args });
}

function renderReviewBody({ personaName, majorUpgradeBrief, ...fields }) {
  const reviewer = reviewerFor(personaName);
  const assessment = reviewer.assess?.({ major_upgrade_brief: majorUpgradeBrief }, {});
  return render({ reviewer, ...fields, ...assessment });
}

function createGitHubMock({
  files,
  priorReviews,
  priorComments,
} = {}) {
  const createdReviews = [];
  const pulls = {
    async get() { return { data: { state: "open", head: { sha: "abc123" }, base: { sha: "base" } } }; },
    listFiles() {},
    listReviews() {},
    listReviewComments() {},
    async createReview(review) {
      createdReviews.push(review);
      return { data: review };
    },
  };
  const github = {
    rest: { pulls },
    async paginate(method) {
      if (method === pulls.listFiles) {
        return (
          files ?? [
            {
              filename: "src/example.js",
              patch: [
                "@@ -1,2 +1,2 @@",
                "-old duplicate",
                "+new duplicate",
              ].join("\n"),
            },
          ]
        );
      }
      if (method === pulls.listReviews) return priorReviews ?? [];
      if (method === pulls.listReviewComments) return priorComments ?? [];
      return [];
    },
  };
  return { createdReviews, github };
}

function createCore() {
  const failures = [];
  const warnings = [];
  const infos = [];
  return {
    failures,
    infos,
    warnings,
    core: {
      setFailed(message) {
        failures.push(message);
      },
      warning(message) {
        warnings.push(message);
      },
      info(message) {
        infos.push(message);
      },
    },
  };
}

function context({ number = 626, sha = "abc123" } = {}) {
  return {
    runId: 123,
    repo: { owner: "VanillaIceCube", repo: "fullstack-template" },
    payload: {
      pull_request: {
        number,
        head: { sha },
        base: { sha: "base" },
      },
    },
  };
}

function review(overrides = {}) {
  return {
    event: "APPROVE",
    summary: "The implementation is sound and ready to proceed.",
    unchanged: false,
    findings: [],
    evidence: [],
    actions: [],
    comments: [],
    ...overrides,
  };
}

test("renders clean approvals with persona-specific identity and no empty groups", () => {
  const cases = [
    {
      personaName: "Obi-Wan Code-nobi",
      expected:
        "## ⚔️ Obi-Wan Code-nobi\n\n**Approved.** The path is clear and the implementation is ready to proceed.",
      summary:
        "**Approved.** The path is clear and the implementation is ready to proceed.",
    },
    {
      personaName: "Lint Eastwood",
      expected:
        "## 🤠 Lint Eastwood\n\n**Approved.** The build is clean and this one can ride.",
      summary: "**Approved.** The build is clean and this one can ride.",
    },
    {
      personaName: "RoboCop",
      expected:
        "## 🤖 RoboCop\n\n**APPROVED.** Security gates are clear. No actionable risk detected.",
      summary:
        "**APPROVED.** Security gates are clear. No actionable risk detected.",
    },
  ];

  for (const item of cases) {
    assert.equal(
      renderReviewBody({
        personaName: item.personaName,
        summary:
          item.summary ??
          "**Approved.** The path is clear and the implementation is ready to proceed.",
      }),
      item.expected,
    );
  }
});

test("renders only populated findings, evidence, and action groups", () => {
  assert.equal(
    renderReviewBody({
      personaName: "Obi-Wan Code-nobi",
      summary:
        "**Changes requested.** Most of the path is sound, but one publishing edge case remains.",
      findings: [
        {
          path: ".github/actions/publish-ai-review/publish-ai-review.js",
          line: 281,
          body: "A new unplaceable finding can be discarded.",
        },
      ],
      evidence: ["The duplicate shortcut runs before the finding is retained."],
      actions: ["Preserve the finding and add behavioral coverage."],
    }),
    [
      "## ⚔️ Obi-Wan Code-nobi",
      "",
      "**Changes requested.** Most of the path is sound, but one publishing edge case remains.",
      "",
      "## 🔎 Findings",
      "",
      "- `.github/actions/publish-ai-review/publish-ai-review.js:281` — A new unplaceable finding can be discarded.",
      "",
      "## 📚 Evidence reviewed",
      "",
      "- The duplicate shortcut runs before the finding is retained.",
      "",
      "## ✅ Next step",
      "",
      "- Preserve the finding and add behavioral coverage.",
    ].join("\n"),
  );
});

test("renders a structured major-upgrade brief without treating it as a finding", () => {
  assert.equal(
    renderReviewBody({
      personaName: "Obi-Wan Code-nobi",
      summary:
        "**Approved.** The update is ready for the normal gates to decide.",
      majorUpgradeBrief: {
        dependency: "react-router 6.30.4 → 7.18.1 (npm)",
        upgrade_story:
          "Dependabot found a new major version during its version scan; no security trigger is evidenced. The upstream router changed compatibility requirements and public behavior, and the application gains the maintained router line and its documented fixes.",
        repository_impact:
          "Routing is configured in `frontend/src/App.jsx`; the supplied evidence identifies no removed API usage.",
        recommendation:
          "The path is clear: merge after the normal required checks pass.",
        sources: [
          "https://github.com/remix-run/react-router/releases/tag/react-router%407.18.1",
        ],
      },
    }),
    [
      "## ⚔️ Obi-Wan Code-nobi",
      "",
      "**Approved.** The update is ready for the normal gates to decide.",
      "",
      "## Major upgrade brief",
      "",
      "- **Dependency:** react-router 6.30.4 → 7.18.1 (npm)",
      "- **Why this upgrade matters:** Dependabot found a new major version during its version scan; no security trigger is evidenced. The upstream router changed compatibility requirements and public behavior, and the application gains the maintained router line and its documented fixes.",
      "- **Repository impact:** Routing is configured in `frontend/src/App.jsx`; the supplied evidence identifies no removed API usage.",
      "- **Recommendation:** The path is clear: merge after the normal required checks pass.",
      "- **Sources:** https://github.com/remix-run/react-router/releases/tag/react-router%407.18.1",
    ].join("\n"),
  );
});

test("fails visibly instead of publishing an incomplete required major-upgrade brief", async () => {
  const { createdReviews, github } = createGitHubMock();
  const { core, failures } = createCore();

  await publishAiReview({
    publish: true,
    github,
    context: context(),
    core,
    personaName: "Obi-Wan Code-nobi",
    requireMajorUpgradeBrief: true,
    raw: JSON.stringify(
      review({
        major_upgrade_brief: {
          dependency: "example 1.0.0 → 2.0.0 (npm)",
        },
      }),
    ),
  });

  assert.equal(failures.length, 1);
  assert.match(
    failures[0],
    /missing upgrade_story, repository_impact, recommendation, sources/,
  );
  assert.equal(createdReviews.length, 0);
});

test("publishes every compact major-upgrade field after normalization", async () => {
  const { createdReviews, github } = createGitHubMock();
  const { core, failures } = createCore();

  await publishAiReview({
    publish: true,
    github,
    context: context(),
    core,
    personaName: "Obi-Wan Code-nobi",
    requireMajorUpgradeBrief: true,
    raw: JSON.stringify(
      review({
        summary:
          "**Approved.** The breaking change does not touch this deployment; the path is clear after one smoke test.",
        major_upgrade_brief: {
          dependency: "gunicorn 25.3.0 → 26.0.0 (pip)",
          upgrade_story:
            "Dependabot discovered the new major during its version scan; no security trigger is evidenced. Gunicorn removed the Eventlet worker, while the service gains stricter HTTP validation and request-smuggling hardening.",
          repository_impact:
            "`backend/Dockerfile` invokes the default synchronous worker, so no Eventlet migration is identified.",
          recommendation:
            "Merge after a production-container startup smoke test.",
          sources: ["https://github.com/benoitc/gunicorn/releases/tag/26.0.0"],
        },
      }),
    ),
  });

  assert.deepEqual(failures, []);
  assert.equal(createdReviews.length, 1);
  assert.match(createdReviews[0].body, /Why this upgrade matters/);
  assert.match(createdReviews[0].body, /Repository impact/);
  assert.match(createdReviews[0].body, /backend\/Dockerfile/);
  assert.match(createdReviews[0].body, /request-smuggling hardening/);
  assert.match(createdReviews[0].body, /gunicorn\/releases\/tag\/26\.0\.0/);
});

test("renders an infrastructure-only RoboCop comment without implying approval", () => {
  assert.equal(
    renderReviewBody({
      personaName: "RoboCop",
      summary:
        "**COMMENT — REVIEW INCOMPLETE.** CodeQL scope detection failed before analysis began.",
      evidence: [
        "CodeQL analyzers did not run.",
        "Dependency and malware gates passed.",
      ],
      actions: ["Rerun CodeQL after the API rate limit clears."],
    }),
    [
      "## 🤖 RoboCop",
      "",
      "**COMMENT — REVIEW INCOMPLETE.** CodeQL scope detection failed before analysis began.",
      "",
      "## 📋 Evidence",
      "",
      "- CodeQL analyzers did not run.",
      "- Dependency and malware gates passed.",
      "",
      "## ▶️ Directive",
      "",
      "- Rerun CodeQL after the API rate limit clears.",
    ].join("\n"),
  );
});

test("renders varied model-authored unchanged summaries without preset copy", () => {
  assert.equal(
    renderReviewBody({
      personaName: "Obi-Wan Code-nobi",
      summary:
        "**Approved — the path still runs true.** No new code-quality disturbance has surfaced since the previous review.",
    }),
    "## ⚔️ Obi-Wan Code-nobi\n\n**Approved — the path still runs true.** No new code-quality disturbance has surfaced since the previous review.",
  );
  assert.equal(
    renderReviewBody({
      personaName: "Lint Eastwood",
      summary:
        "**Changes requested — this gate stays hitched.** No fresh build trouble joined the posse, but the earlier blocker remains.",
    }),
    "## 🤠 Lint Eastwood\n\n**Changes requested — this gate stays hitched.** No fresh build trouble joined the posse, but the earlier blocker remains.",
  );
  assert.equal(
    renderReviewBody({
      personaName: "RoboCop",
      summary:
        "**COMMENT — THREAT PICTURE UNCHANGED.** Existing evidence remains incomplete; no new security finding is authorized.",
    }),
    "## 🤖 RoboCop\n\n**COMMENT — THREAT PICTURE UNCHANGED.** Existing evidence remains incomplete; no new security finding is authorized.",
  );
});

test("publishes new request changes and fails the required check", async () => {
  const { createdReviews, github } = createGitHubMock();
  const { core, failures, warnings } = createCore();
  const inlineBody =
    "`Function` triggers `no-new-func`, which blocks the lint gate. Replace it with a lint-compliant execution method.";

  await publishAiReview({
    publish: true,
    github,
    context: context(),
    core,
    personaName: "Lint Eastwood",
    raw: JSON.stringify(
      review({
        event: "REQUEST_CHANGES",
        summary:
          "The tests made it through town, but lint caught one blocking warning. See the inline finding.",
        comments: [{ path: "src/example.js", line: 1, body: inlineBody }],
      }),
    ),
  });

  assert.deepEqual(failures, ["Lint Eastwood requested changes."]);
  assert.deepEqual(warnings, []);
  assert.equal(createdReviews.length, 1);
  assert.doesNotMatch(createdReviews[0].body, /no-new-func/);
  assert.deepEqual(createdReviews[0].comments, [
    { path: "src/example.js", line: 1, side: "RIGHT", body: inlineBody },
  ]);
});

test("keeps a repeated blocking verdict failed while preserving findings", async () => {
  const priorBody = renderReviewBody({
    personaName: "Obi-Wan Code-nobi",
    event: "REQUEST_CHANGES",
    summary: "One publishing edge case remains.",
  });
  const { createdReviews, github } = createGitHubMock({
    priorReviews: [
      {
        id: 42,
        state: "CHANGES_REQUESTED",
        submitted_at: "2026-07-12T00:00:00Z",
        body: priorBody,
        user: { login: "obi-wan-code-nobi-reviewer[bot]" },
      },
    ],
    priorComments: [
      {
        path: "src/example.js",
        line: 1,
        body: "Duplicate inline finding",
        diff_hunk: "@@ -1,2 +1,2 @@",
        pull_request_review_id: 42,
        user: { login: "obi-wan-code-nobi-reviewer[bot]" },
      },
    ],
  });
  const { core, failures, infos, warnings } = createCore();

  await publishAiReview({
    publish: true,
    github,
    context: context(),
    core,
    personaName: "Obi-Wan Code-nobi",
    raw: JSON.stringify(
      review({
        event: "REQUEST_CHANGES",
        unchanged: true,
        summary: "One publishing edge case remains.",
        comments: [
          { path: "src/example.js", line: 1, body: "Duplicate inline finding" },
          { path: "src/example.js", line: 99, body: "First new finding" },
          { path: "src/other.js", line: 120, body: "Second new finding" },
        ],
      }),
    ),
  });

  assert.deepEqual(failures, ["Obi-Wan Code-nobi requested changes."]);
  assert.deepEqual(warnings, []);
  assert.equal(createdReviews.length, 1);
  assert.equal(createdReviews[0].comments, undefined);
  assert.match(
    createdReviews[0].body,
    /`src\/example\.js:99` — First new finding/,
  );
  assert.match(
    createdReviews[0].body,
    /`src\/other\.js:120` — Second new finding/,
  );
  assert.doesNotMatch(createdReviews[0].body, /Automation notes/);
  assert.deepEqual(infos, [
    "1 duplicate Obi-Wan Code-nobi inline comment(s) were suppressed.",
    "2 Obi-Wan Code-nobi finding(s) were moved into the review body.",
  ]);
});

test("keeps approval and comment verdict checks successful", async () => {
  for (const event of ["APPROVE", "COMMENT"]) {
    const { createdReviews, github } = createGitHubMock();
    const { core, failures } = createCore();

    await publishAiReview({
    publish: true,
      github,
      context: context(),
      core,
      personaName: "RoboCop",
      codeqlApprovalEligible: true,
      raw: JSON.stringify(review({ event })),
    });

    assert.deepEqual(failures, []);
    assert.equal(createdReviews.length, 1);
    assert.equal(createdReviews[0].event, event);
  }
});

test("a CodeQL evidence gap blocks only RoboCop approvals and preserves real findings", async () => {
  for (const event of ["APPROVE", "COMMENT", "REQUEST_CHANGES"]) {
    for (const codeqlApprovalEligible of [false, undefined]) {
      const { createdReviews, github } = createGitHubMock();
      const { core, failures } = createCore();
      await publishAiReview({
        publish: true, github, context: context(), core, personaName: "RoboCop", codeqlApprovalEligible,
        raw: JSON.stringify(review({
          event, summary: "Security verdict",
          findings: event === "REQUEST_CHANGES" ? [{ body: "Unvalidated redirect target" }] : [],
        })),
      });
      if (event === "APPROVE") {
        assert.deepEqual(createdReviews, []);
        assert.match(failures[0], /cannot approve without verified CodeQL evidence/);
      } else {
        assert.equal(createdReviews[0].event, event);
        assert.equal(failures.length, event === "REQUEST_CHANGES" ? 1 : 0);
        if (event === "REQUEST_CHANGES") assert.match(createdReviews[0].body, /Unvalidated redirect target/);
      }
    }
  }
});

test("keeps the model-authored summary when it declares no new material", async () => {
  const { createdReviews, github } = createGitHubMock({
    priorReviews: [
      {
        id: 42,
        state: "APPROVED",
        submitted_at: "2026-07-12T00:00:00Z",
        body: "Previous approval",
        user: { login: "obi-wan-code-nobi-reviewer[bot]" },
      },
    ],
  });
  const { core } = createCore();

  await publishAiReview({
    publish: true,
    github,
    context: context(),
    runAttempt: 1,
    core,
    personaName: "Obi-Wan Code-nobi",
    raw: JSON.stringify(
      review({
        unchanged: true,
        summary:
          "**Approved — the path still runs true.** No materially new concerns emerged.",
      }),
    ),
  });

  assert.equal(
    createdReviews[0].body,
    renderReviewBody({
      personaName: "Obi-Wan Code-nobi",
      summary:
        "**Approved — the path still runs true.** No materially new concerns emerged.",
    }) + "\n\n<!-- agent-hub-run:123:abc123:1 -->",
  );
  assert.equal(createdReviews[0].event, "APPROVE");
});

test("preserves a major-upgrade brief on an unchanged review", async () => {
  const { createdReviews, github } = createGitHubMock({
    priorReviews: [
      {
        id: 42,
        state: "APPROVED",
        submitted_at: "2026-07-12T00:00:00Z",
        body: "Previous approval",
        user: { login: "obi-wan-code-nobi-reviewer[bot]" },
      },
    ],
  });
  const { core } = createCore();

  await publishAiReview({
    publish: true,
    github,
    context: context(),
    core,
    personaName: "Obi-Wan Code-nobi",
    raw: JSON.stringify(
      review({
        unchanged: true,
        summary: "**Approved.** The earlier verdict remains sound.",
        major_upgrade_brief: {
          dependency: "react-router 6.30.4 → 7.18.1 (npm)",
          recommendation: "Merge after the required checks pass.",
        },
      }),
    ),
  });

  assert.match(createdReviews[0].body, /## Major upgrade brief/);
  assert.match(createdReviews[0].body, /react-router 6\.30\.4 → 7\.18\.1/);
});

test("logs malformed comments internally instead of adding automation notes", async () => {
  const { createdReviews, github } = createGitHubMock();
  const { core, warnings } = createCore();

  await publishAiReview({
    publish: true,
    github,
    context: context(),
    core,
    personaName: "RoboCop",
    codeqlApprovalEligible: true,
    raw: JSON.stringify(
      review({
        comments: [{ path: "src/example.js", line: 1, body: "" }],
      }),
    ),
  });

  assert.deepEqual(warnings, [
    "1 malformed RoboCop inline comment(s) were omitted.",
  ]);
  assert.doesNotMatch(createdReviews[0].body, /Automation notes/);
});

test("unknown reviewer identities stop before publishing", async () => {
  const { createdReviews, github } = createGitHubMock();
  const args = { github, core: createCore().core, context: context(), publish: true, raw: JSON.stringify(review()) };
  await assert.rejects(publishAiReview({ ...args, personaName: "Unknown" }), /Unknown reviewer/);
  assert.equal(createdReviews.length, 0);
});

for (const { name, input, expectedLines } of reviewBodies) {
  test("renders the review body: " + name, () => {
    assert.equal(renderReviewBody(input), expectedLines.join("\n"));
  });
}

test("retains independent body findings for duplicate inline comments and unchanged verdicts", async () => {
  for (const duplicate of [true, false]) {
    const bot = { login: "obi-wan-code-nobi-reviewer[bot]" };
    const inline = { path: "src/example.js", line: 1, body: "Already reported inline" };
    const { createdReviews, github } = createGitHubMock({
      priorReviews: [{
        id: 42, state: "CHANGES_REQUESTED", submitted_at: "2026-07-12T00:00:00Z",
        body: "Previous blocking review", user: bot,
      }],
      priorComments: [{ ...inline, pull_request_review_id: 42, diff_hunk: "@@ -1,2 +1,2 @@", user: bot }],
    });
    const { core, failures } = createCore();

    await publishAiReview({
    publish: true,
      github, context: context(), core, personaName: "Obi-Wan Code-nobi",
      raw: JSON.stringify(review({
        event: "REQUEST_CHANGES",
        unchanged: !duplicate,
        findings: ["Independent actionable body finding"],
        comments: duplicate ? [inline] : [],
      })),
    });

    assert.deepEqual(failures, ["Obi-Wan Code-nobi requested changes."]);
    assert.equal(createdReviews.length, 1);
    assert.equal(createdReviews[0].event, "REQUEST_CHANGES");
    assert.equal(createdReviews[0].comments, undefined);
    assert.match(createdReviews[0].body, /Independent actionable body finding/);
    assert.doesNotMatch(createdReviews[0].body, /Already reported inline/);
  }
});

test("requires valid HTTP(S) source strings for an otherwise complete major-upgrade brief", async () => {
  const invalid = [{}, "arbitrary prose", "https://", "https:/example.test", "https:///example.test",
    "https://[invalid]", "https://example.test/with spaces", "https://example.test/%GG",
    "ftp://example.test/release", "javascript:alert(1)", "",
    "https://user@example.test/release", "https://:fixture-password@example.test/release"];
  const valid = ["http://example.test/notes", "https://example.test/release?q=v2%20notes"];
  for (const sources of [[], invalid, [...invalid, ...valid]]) {
    const { createdReviews, github } = createGitHubMock();
    const { core, failures } = createCore();

    await publishAiReview({
    publish: true,
      github, context: context(), core, personaName: "Obi-Wan Code-nobi", requireMajorUpgradeBrief: true,
      raw: JSON.stringify(review({
        major_upgrade_brief: {
          dependency: "example 1 to 2",
          upgrade_story: "The upstream project removed a deprecated API.",
          repository_impact: "The application uses its replacement.",
          recommendation: "Merge after the required checks pass.",
          sources,
        },
      })),
    });

    if (sources.includes(valid[0])) {
      assert.equal(createdReviews.length, 1);
      assert.deepEqual(failures, []);
      assert.equal(createdReviews[0].event, "APPROVE");
      assert.ok(createdReviews[0].body.includes("**Sources:** " + valid.join(", ")));
      assert.doesNotMatch(createdReviews[0].body, /\[object Object\]|arbitrary prose|ftp:|%GG|user@|fixture-password/);
    } else {
      assert.equal(failures.length, 1);
      assert.match(failures[0], /missing sources/);
      assert.equal(createdReviews.length, 0);
    }
  }
});

test("a verified lockfile review publishes the chosen verdict on the exact head without promoting comments", async () => {
  for (const event of ["COMMENT", "APPROVE"]) {
    const { github, createdReviews } = createGitHubMock({ files: [{ filename: "frontend/package-lock.json" }] });
    const { core, failures } = createCore();
    const ctx = context({ number: 505 });
    ctx.payload.pull_request.user = { login: "dependabot[bot]" };
    await publishAiReview({
      publish: true, github, context: ctx, core, personaName: "Obi-Wan Code-nobi",
      raw: JSON.stringify(review({ event, summary: "The declared semver change matches the lockfile." })),
    });
    assert.deepEqual(failures, []);
    assert.equal(createdReviews.length, 1);
    assert.equal(createdReviews[0].commit_id, ctx.payload.pull_request.head.sha);
    assert.equal(createdReviews[0].event, event);
  }
});

test("missing App identity or an expired session stops the write", async () => {
  const { github, createdReviews } = createGitHubMock();
  const args = { publish: true, github, context: context(), core: createCore().core,
    raw: JSON.stringify(review()), personaName: "Obi-Wan Code-nobi" };
  await assert.rejects(publishAiReview({ ...args, appSlug: "" }), /App identity/);
  await assert.rejects(publishAiReview({ ...args, deadline: 1 }), /deadline/);
  assert.deepEqual(createdReviews, []);
});

test("a changed PR head cannot receive an obsolete model verdict", async () => {
  const { github, createdReviews } = createGitHubMock();
  const { core, failures } = createCore();
  await publishAiReview({
    publish: true, github, context: context({ sha: "obsolete-head" }), core,
    raw: JSON.stringify(review()), personaName: "Obi-Wan Code-nobi" });
  assert.equal(createdReviews.length, 0);
  assert.match(failures[0], /base or head changed/);
});

test("delivery reads independent evidence with the workflow token and rechecks the base", async () => {
  const { github, createdReviews } = createGitHubMock();
  const pull = { state: "open", head: { repo: { id: 1 }, sha: "abc123" }, base: { sha: "base", ref: "main", repo: { id: 1 } }, number: 2 };
  github.rest.pulls.get = async () => ({ data: pull });
  const calls = [];
  github.constructor = class {
    constructor({ auth }) {
      assert.equal(auth, "synthetic-evidence");
      const read = async () => calls.push(auth);
      this.rest = { checks: { listForRef: read }, repos: { getCombinedStatusForRef: read, getBranchRules: read } };
    }
  };
  const session = { started: Date.now(), target: { id: 1, pr: 2, head: "abc123", base: "base" }, mode: "preview", role: "code",
    reviewer: { login: "obi-wan-code-nobi-reviewer[bot]" } };
  const env = { SESSION: JSON.stringify(session), EVIDENCE_TOKEN: "synthetic-evidence", REVIEW_BODY: JSON.stringify(review()) };
  const core = { info() {}, warning() {}, setFailed: assert.fail,
    summary: { addHeading() { return this; }, addCodeBlock() { return this; }, async write() {} } };
  const runtime = { github, context: { repo: {}, payload: { repository: { id: 1 } } }, core };
  await deliver(runtime, env);
  assert.equal(calls.length, 3);
  assert.deepEqual(createdReviews, []);
  const expired = JSON.stringify({ ...session, started: 1 });
  await assert.rejects(deliver(runtime, { ...env, SESSION: expired }), /deadline/);
  pull.base.sha = "changed";
  await assert.rejects(deliver(runtime, env), /Stale/);
});

test("preview preserves blocking, invalid-output and stale-head failures without writing a review", async () => {
  for (const [raw, sha, blocked] of [
    [JSON.stringify(review()), "abc123", false],
    [JSON.stringify(review({ event: "REQUEST_CHANGES" })), "abc123", true],
    ["invalid", "abc123", true],
    [JSON.stringify(review()), "changed", true],
  ]) {
    const { createdReviews, github } = createGitHubMock();
    const messages = [];
    const entries = [];
    const summary = {
      addHeading() { return this; },
      addCodeBlock(text) { entries.push(JSON.parse(text)); return this; },
      async write() {},
    };
    await publishAiReview({
      personaName: "Obi-Wan Code-nobi",
      github, context: context({ sha }), raw, appSlug: "fixture",
      core: { summary, info() {}, warning() {}, setFailed: msg => messages.push(msg) },
    });
    assert.deepEqual(createdReviews, []);
    if (entries.length) {
      assert.equal(entries[0].event, JSON.parse(raw).event);
      assert.equal(entries[0].head, sha);
      assert.ok(entries[0].body.length);
    }
    assert.equal(messages.length > 0, blocked);
  }
});

test("a retry reuses its own native review and keeps a blocking verdict", async () => {
  const sameDelivery = {
    commit_id: "abc123", state: "CHANGES_REQUESTED", user: { login: "obi-wan-code-nobi-reviewer[bot]" },
    body: "Review detail\n\n<!-- agent-hub-run:123:abc123:1 -->",
  };
  const { createdReviews, github } = createGitHubMock({ priorReviews: [sameDelivery] });
  const messages = [];
  await publishAiReview({
    personaName: "Obi-Wan Code-nobi",
    github, context: context(), publish: true, appSlug: "obi-wan-code-nobi-reviewer",
    runAttempt: 1,
    raw: JSON.stringify(review({ event: "REQUEST_CHANGES" })),
    core: { info() {}, warning() {}, setFailed: msg => messages.push(msg) },
  });
  assert.deepEqual(createdReviews, []);
  assert.ok(messages.some(message => message.includes("requested changes")));
});

test("a new attempt can revise a prior verdict on the same head and deduplicate its own review", async () => {
  const user = { login: "obi-wan-code-nobi-reviewer[bot]" };
  const priorReviews = [{
    commit_id: "abc123",
    state: "CHANGES_REQUESTED",
    user,
    body: "First attempt\n\n<!-- agent-hub-run:123:abc123:1 -->",
  }];
  const { createdReviews, github } = createGitHubMock({ priorReviews });
  const { core, failures } = createCore();
  const args = {
    personaName: "Obi-Wan Code-nobi",
    github,
    context: context(),
    core,
    publish: true,
    runAttempt: 2,
    raw: JSON.stringify(review()),
  };

  await publishAiReview(args);
  assert.deepEqual(failures, []);
  assert.equal(createdReviews.length, 1);
  const approval = createdReviews[0];
  assert.equal(approval.event, "APPROVE");
  assert.match(approval.body, /<!-- agent-hub-run:123:abc123:2 -->$/);

  priorReviews.push({ ...approval, state: "APPROVED", user });
  await publishAiReview(args);
  assert.deepEqual(failures, []);
  assert.equal(createdReviews.length, 1);
});

test("a published attempt rejects a conflicting verdict and a stale attempt", async () => {
  const priorReviews = [{
    commit_id: "abc123",
    state: "APPROVED",
    user: { login: "obi-wan-code-nobi-reviewer[bot]" },
    body: "Second attempt\n\n<!-- agent-hub-run:123:abc123:2 -->",
  }];
  for (const [runAttempt, reason] of [
    [2, /already published a different verdict/],
    [1, /newer attempt already published/],
  ]) {
    const { createdReviews, github } = createGitHubMock({ priorReviews });
    const { core, failures } = createCore();
    await publishAiReview({
      personaName: "Obi-Wan Code-nobi",
      github,
      context: context(),
      core,
      publish: true,
      runAttempt,
      raw: JSON.stringify(review({ event: "REQUEST_CHANGES" })),
    });
    assert.deepEqual(createdReviews, []);
    assert.equal(failures.length, 1);
    assert.match(failures[0], reason);
  }
});

test("a reviewer cannot approve a pull request authored by the same GitHub App", async () => {
  const caller = context();
  caller.payload.pull_request.user = { login: "fixture[bot]" };
  const { github, createdReviews } = createGitHubMock();
  const messages = [];
  await publishAiReview({
    personaName: "Obi-Wan Code-nobi",
    github, context: caller, publish: true, raw: JSON.stringify(review()), appSlug: "fixture",
    core: { info() {}, warning() {}, setFailed: msg => messages.push(msg) },
  });
  assert.deepEqual(createdReviews, []);
  assert.ok(messages.some(message => message.includes("cannot approve its own")));
});

test("inline review placement counts ++ source and ignores Git's missing-newline marker", async () => {
  const path = "src/counter.js";
  const patch = [
    "@@ -1 +1,2 @@",
    "-count = 0",
    "\\ No newline at end of file",
    "+++count",
    "+return count",
    "\\ No newline at end of file",
  ].join("\n");
  const { createdReviews, github } = createGitHubMock({ files: [{ filename: path, patch }] });
  const comments = [1, 2].map(line => ({ path, line, body: `Check line ${line}` }));
  await publishAiReview({
    publish: true, github, context: context(), core: createCore().core, personaName: "Lint Eastwood",
    raw: JSON.stringify(review({ event: "COMMENT", comments })),
  });
  assert.deepEqual(createdReviews[0].comments, comments.map(item => ({ ...item, side: "RIGHT" })));
});

test("a fresh run reuses the same App's current approval even when the voice varies", async () => {
  const priorReviews = [{ commit_id: "abc123", state: "APPROVED", user: { login: "obi-wan-code-nobi-reviewer[bot]" },
    body: "Confirmed on this revision.\n\n<!-- agent-hub-run:456:abc123:1 -->" }];
  const { github, createdReviews } = createGitHubMock({ priorReviews });
  const { core, failures } = createCore();
  await publishAiReview({ github, core, context: context(), personaName: "Obi-Wan Code-nobi", publish: true,
    appSlug: "obi-wan-code-nobi-reviewer", raw: JSON.stringify(review({ summary: "Looks good." })) });
  assert.deepEqual(createdReviews, []);
  assert.deepEqual(failures, []);
});