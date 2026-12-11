# 🛠️ AgentHub maintenance

<a id="agenthub-maintenance"></a>

<a id="scope-and-ownership"></a>

## 🧭 Scope and ownership

AgentHub owns the AI reviewers, their prompts and publishing actions, and security alert triage. Each caller controls its triggers, credentials and decision to publish. Infrastructure owns the independent scans and the Dependabot merge policy. [Shared CI contracts](https://github.com/VanillaIceCube/infrastructure/blob/main/docs/MAINTENANCE.md#shared-ci-for-applications)

Flag shared changes in the owning repository and identify affected callers before expanding the rollout. [Setup and permissions](SETUP.md) · [File placement](ARCHITECTURE.md)

## 🔎 Reviewers and alert triage

The three PR review workflows and the alert triage workflow accept `workflow_call`. [Agent roster and workflow files](AGENT_ROSTER.md)

A PR reviewer uses the caller’s repository, PR number and exact head SHA. Callers follow AgentHub’s `main`. Each run loads its code and prompts from the commit GitHub selected for the workflow. The reviewer reads PR source from Git objects in the bare repository at `subject/`. Keep each persona’s GitHub App and OpenAI credentials in the caller, together with its model, reasoning and token settings.

### Alert tickets and recovery

RoboCop matches the feed marker and source alert references in the ticket body. New tickets start in Backlog, use the Bug type, and receive native Priority and Size fields. RoboCop sets the configured parent when the issue has none. It preserves existing labels and higher priorities. Critical alerts get P0. High or unknown severities get P1. [Issue field and priority rules](../.github/actions/track-security-alerts/sync-security-alerts.js)

For an unset Domain, recognized file paths take precedence. Ties use alert severity, then dependency hints. Applications prefer Backend, Frontend, then Cloud when evidence is equal. Infrastructure prefers Cloud, Backend, then Frontend. Source URLs stay on the issue. RoboCop links overlapping tickets across feeds and replacements before closing a superseded issue. Native CodeQL alert-to-issue links use GitHub’s Tracking control.

After local publication, RoboCop checks open tickets across the [six JudeVerse repositories](../.github/actions/track-security-alerts/link-security-sisters.js). It verifies the bot author, repository marker and source links against GitHub’s open alerts. A single shared remediation qualifies two tickets for **Related to**. Titles and generated summaries play no part in matching.

- **Dependabot** requires the same GitHub advisory, package and ecosystem. Vulnerability and malware tickets can share a fix.
- **CodeQL** requires the same rule, file path, line and column range, and Git blob at the scanned commit. An owner-filed counterpart such as [Mera #12](https://github.com/VanillaIceCube/mera-mera-no-mi-chest/issues/12) can receive a link when it cites one local CodeQL alert and names its affected path. Its description, fields and lifecycle stay under manual control.

After a partial failure, rerun the same feed. Local reconciliation saves the lifecycle note before closing a ticket. Sister discovery runs even when coverage is unchanged, so it finds late counterparts and skips links already confirmed on both issues. The writer checks both sides again before and after adding a link. Existing links and parents stay in place. [Triage workflow](../.github/workflows/triage-security.yml) · [Ticket fields](TICKETS.md)

<a id="-preview-and-cutover"></a>

### Preview and cutover

Call the workflow on `main` with the existing reviewer inputs and named secrets. The optional boolean `publish` defaults to `false`. A review preview uses the read-only App token, writes its proposed verdict and inline comments to the run summary, and fails on a blocking or unusable result. Alert previews validate the configured parent issue when a ticket needs one and report how many issues they would create, update or close. An online preview still uses the caller’s inference budget.

Compare previews on the same PR head. All JudeVerse repositories use the repository Actions variable `AGENT_HUB_PUBLISH_REVIEWS`. Set it to `true` to publish native PR reviews after verifying the preview. Clear it to return that repository to preview. Keep the caller’s job names, dependencies and fork exclusions. Publication uses a separate token for each repository and persona. A retry can finish reconciliation after a successful review write. Revert a shared behavior change in AgentHub to roll it back for all callers. [Migration and rollback criteria](https://github.com/VanillaIceCube/agent-hub/issues/8)

AgentHub’s three alert callers pass the feed name to the same triage workflow and use its RoboCop identity. [Scheduled runs](WORKFLOWS.md#-scheduled-runs) · [Caller credentials](SETUP.md#-repository-settings)

## 🧪 Local checks

Use the unit suite when changing alert classification or issue reconciliation. Use the integration fixtures when changing reviewer inputs, publishing or workflow wiring. [Unit tests](../.github/tests/unit) · [Integration fixtures](../.github/tests/integration) · [Install and run both suites](SETUP.md#-local-development)

<a id="reviewer-actions"></a>

## 🧩 Reviewer actions

| Action | What it does |
| --- | --- |
| [get-pr-diff](../.github/actions/get-pr-diff/action.yml) | Fetches the exact PR base and head without creating a worktree, numbers added lines for review and reports whether the complete source diff fits the budget. |
| [get-prior-ai-reviews](../.github/actions/get-prior-ai-reviews/action.yml) | Verifies the reviewer's bot identity and collects bounded, attributed PR discussion for that reviewer. |
| [request-ai-response](../.github/actions/request-ai-response/action.yml) | Validates the model, effort and token limit, calls the Responses API and records aggregate usage. |
| [publish-ai-review](../.github/actions/publish-ai-review/action.yml) | Publishes the reviewer’s verdict on the current PR head and reconciles eligible threads owned by that reviewer. |
| [track-security-alerts](../.github/actions/track-security-alerts/action.yml) | Validates the native issue schema, fetches one feed, groups open findings and reconciles the tracking issues. |

## 🔐 Reviewer contract

Each persona has its own GitHub App and OpenAI credentials. A read-only App token collects evidence. The publishing step mints a separate App token when the caller enables publication. The workflow token reads evidence about checks, statuses and branch rules. PR text, prior discussion and scanner output are untrusted inputs. Forks receive the independent gates. The three review workflows have credentials only on eligible same-repository PRs. [Credential setup](#-reviewers-and-alert-triage)

RoboCop accepts calls to reusable workflows on `main` in VanillaIceCube/infrastructure and VanillaIceCube/agent-hub with their designated credentials. It reviews changes to the workflow implementation, permissions and secret use. Third-party references require a full commit SHA.

**Inputs and budgets.** All three reviewers accept a complete source diff up to 2,000,000 bytes. A larger diff gets an incomplete-review notice and a failing check. Infrastructure includes all lockfiles. The prior-discussion collector limits pages, entries and UTF-8 bytes and identifies truncated or unavailable history. The code-review context also bounds changed-file content.

**Model requests.** The defaults are `gpt-6-luna`, medium effort and 16,000 output tokens. Each caller passes its repository’s optional `AI_REVIEW_*` overrides. The shared request action applies the defaults for reviewers and alert triage and records the effective settings with each request. The [request policy](../.github/actions/request-ai-response/request-ai-response.js) rejects unsupported values before a request. Each call records aggregate usage and latency. Web search is available to the code reviewer only for Dependabot major-upgrade evidence.

**Verdicts and threads.** `REQUEST_CHANGES` fails the check even when the same finding appeared earlier. Valid `APPROVE` and `COMMENT` results pass. Missing credentials, malformed output, incomplete major-upgrade evidence or an outdated head prevent an approval. To resolve one of its own threads, the [publisher](../.github/actions/publish-ai-review/reconcile-ai-review.js) verifies the current head, original author, complete conversation, exact source replacement, approval and successful independent checks. Threads with another participant or insufficient evidence stay open. It checks the result after mutation and handles head changes without treating stale feedback as resolved. Writers for the same persona and PR are serialized.

**Alert tracking.** The [alert action](../.github/actions/track-security-alerts/action.yml) reads feeds with RoboCop’s read-only token and uses a separate write token to reconcile issues when publication is enabled. It accounts for every source alert before closing superseded issues. Empty feeds still reconcile existing tickets. [Alert tickets and recovery](#alert-tickets-and-recovery)

The request action accepts four files directly under `RUNNER_TEMP`, named `code-review-context.txt`, `build-review-context.txt`, `security-review-context.txt`, and `security-alerts.json`. Each must be a regular file with a single hard link. The action rejects symbolic links.

### CodeQL evidence

The PR caller runs scoped analyzers. A separate `alert-codeql.yml` caller scans the default branch daily. A manual scan with `scan_only` enabled also supplies a baseline. AgentHub additionally scans pushes to `main`. A manual run that only reconciles issues supplies no scan.

For an expected PR skip, RoboCop verifies that language’s baseline. For the standalone missing `on.push` warning from a successful analyzer on the current PR run, it verifies **every applicable language** before marking that warning `informational_pr_caller`. A language omitted because Git confirms it is absent from both PR trees remains out of scope. Other annotations, findings and failed gates retain their own verdicts.

The [collector](../.github/scripts/get-security-evidence.js) checks the active workflow’s five most recent default-branch runs and the 100 newest CodeQL analyses. It skips only confirmed reconciliation-only dispatches. The latest scan and applicable analyzer jobs must succeed. The [evaluator](../.github/scripts/evaluate-codeql-results.js) matches each upload to the branch, workflow job, language category, environment, scan commit and job time window. It allows 48 hours for the daily schedule and runner delays. A later change to the branch tip does not by itself invalidate a scheduled scan.

If coverage is missing, stale, failed or ambiguous, inspect the reported run and the language’s analysis before retrying. The publisher rejects a RoboCop approval when `approval_eligible` is missing or false. A `COMMENT` can pass Required CI while Dependabot Policy still requires all three native approvals on the exact PR head. After a reviewer change reaches `main`, verify both checks on a fresh authorized Dependabot run. An old run can retain its original reviewer revision.
