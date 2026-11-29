# 🛠️ AgentHub maintenance

<a id="agenthub-maintenance"></a>

<a id="scope-and-ownership"></a>

## 🧭 Scope and ownership

AgentHub owns the AI reviewers, their prompts and publishing actions, and security alert triage. Each caller controls its triggers, credentials and decision to publish. Infrastructure owns the independent scans and the Dependabot merge policy. [Shared CI contracts](https://github.com/VanillaIceCube/infrastructure/blob/main/docs/MAINTENANCE.md#shared-ci-for-applications)

Flag shared changes in the owning repository and identify affected callers before expanding the rollout. [Setup and permissions](SETUP.md) · [File placement](ARCHITECTURE.md)

## 🔎 Reviewers and alert triage

| Workflow | Identity | Evidence and result |
| --- | --- | --- |
| [Code review](../.github/workflows/review-code.yml) | Obi-Wan Code-nobi | Reads the PR diff and prior reviews. Major Dependabot updates also need primary-source upgrade evidence. |
| [Build review](../.github/workflows/review-build.yml) | Lint Eastwood | Reads lint and test statuses and their bounded logs. |
| [Security review](../.github/workflows/review-security.yml) | RoboCop | Reads CodeQL scope and results, dependency and malware reports, and the secret scan result. |
| [Security alert triage](../.github/workflows/triage-security.yml) | RoboCop | Reads one feed from the caller, matches alerts to existing issues, and creates, updates or closes tickets in that repository. |

These four entry points accept `workflow_call`. A PR reviewer uses the caller’s repository, PR number and exact head SHA. Callers follow AgentHub’s `main`. Each run loads its code and prompts from the commit GitHub selected for the workflow. The PR is checked out in `subject/` as review data. Keep each persona’s GitHub App and OpenAI credentials in the caller, together with its model, reasoning and token settings.

### Alert tickets and recovery

RoboCop matches the feed marker and source alert references in the ticket body. New tickets use the Bug type, native Priority and Size fields, and the configured parent when the issue has none. It preserves existing labels and higher priorities. Critical alerts get P0. High or unknown severities get P1. [Issue field and priority rules](../.github/actions/track-security-alerts/sync-security-alerts.js)

For an unset Domain, recognized file paths take precedence. Ties use alert severity, then dependency hints. Applications prefer Backend, Frontend, then Cloud when evidence is equal. Infrastructure prefers Cloud, Backend, then Frontend. Source URLs stay on the issue. RoboCop links overlapping tickets across feeds and replacements before closing a superseded issue. Native CodeQL alert-to-issue links use GitHub’s Tracking control.

After a partial failure, rerun the same feed. The action reads the saved issue metadata and records the lifecycle note before closing. [Triage workflow](../.github/workflows/triage-security.yml) · [Ticket fields](TICKETS.md)

<a id="-preview-and-cutover"></a>

### Preview and cutover

Call the workflow on `main` with the existing reviewer inputs and named secrets. The optional boolean `publish` defaults to `false`. A review preview uses the read-only App token, writes its proposed verdict and inline comments to the run summary, and fails on a blocking or unusable result. Alert previews validate the configured parent issue when a ticket needs one and report how many issues they would create, update or close. An online preview still uses the caller’s inference budget.

Compare the preview and the existing reviewer on the same PR head. To enable publication, set `publish: true` in that repository’s caller. Keep its job name, dependencies and fork exclusions. The publisher then mints a separate token for that repository and persona. A retry can finish reconciliation after a successful review write. Set `publish: false` to return one caller to preview. Revert a shared behavior change in AgentHub to roll it back for all callers. [Migration and rollback criteria](https://github.com/VanillaIceCube/agent-hub/issues/8)

Each repository schedules CodeQL, malware and vulnerability triage at midnight Pacific and can start any feed manually. All three pass the feed name to the same ticket workflow. CodeQL starts a full scan alongside its scheduled ticket run. A manual CodeQL run updates tickets by default and offers a scan-only checkbox. AgentHub uses its own RoboCop credentials and native issue fields when handling its own alerts. [CodeQL](../.github/workflows/alert-codeql.yml) · [Malware](../.github/workflows/alert-malware.yml) · [Vulnerability](../.github/workflows/alert-vulnerability.yml) · [Retired Jules workflows](https://github.com/VanillaIceCube/infrastructure/issues/117)

## 🧪 Local checks

From the repository root, run both suites with Node 24. Unit tests cover alert evaluation and issue reconciliation. Integration tests exercise the workflows and actions together using fixture pull requests, model responses and GitHub clients. [Unit tests](../.github/tests/unit) · [Integration tests](../.github/tests/integration)

```sh
npm ci --prefix .github --ignore-scripts --no-audit --no-fund
npm test --prefix .github
```

<a id="reviewer-actions"></a>

## 🧩 Reviewer actions

| Action | What it does |
| --- | --- |
| [get-pr-diff](../.github/actions/get-pr-diff/action.yml) | Reads the PR’s base and head from Git, numbers added lines for review and reports whether the complete source diff fits the budget. |
| [get-prior-ai-reviews](../.github/actions/get-prior-ai-reviews/action.yml) | Verifies the reviewer's bot identity and collects bounded, attributed PR discussion for that reviewer. |
| [request-ai-response](../.github/actions/request-ai-response/action.yml) | Validates the model, effort and token limit, calls the Responses API and records aggregate usage. |
| [publish-ai-review](../.github/actions/publish-ai-review/action.yml) | Publishes the reviewer’s verdict on the current PR head and reconciles eligible threads owned by that reviewer. |
| [track-security-alerts](../.github/actions/track-security-alerts/action.yml) | Validates the native issue schema, fetches one feed, groups open findings and reconciles the tracking issues. |

## 🔐 Reviewer contract

Each persona has its own GitHub App and OpenAI credentials. A read-only App token collects evidence. The publishing step mints a separate App token when the caller enables publication. The workflow token reads evidence about checks, statuses and branch rules. PR text, prior discussion and scanner output are untrusted inputs. Forks receive the independent gates. The three review workflows have credentials only on eligible same-repository PRs. [Credential setup](#-reviewers-and-alert-triage)

RoboCop accepts calls to reusable workflows on `main` in VanillaIceCube/infrastructure and VanillaIceCube/agent-hub with their designated credentials. It reviews changes to the workflow implementation, permissions and secret use. Third-party references require a full commit SHA.

**Inputs and budgets.** All three reviewers accept a complete source diff up to 2,000,000 bytes. A larger diff gets an incomplete-review notice and a failing check. Infrastructure includes all lockfiles. The prior-discussion collector limits pages, entries and UTF-8 bytes and identifies truncated or unavailable history. The code-review context also bounds changed-file content.

**Model requests.** The defaults are `gpt-6-luna`, medium effort and 16,000 output tokens. The caller resolves the optional `AI_REVIEW_*` settings. The [request policy](../.github/actions/request-ai-response/request-ai-response.js) rejects unsupported values before a request. Each call records aggregate usage and latency. Web search is available to the code reviewer only for Dependabot major-upgrade evidence.

**Verdicts and threads.** `REQUEST_CHANGES` fails the check even when the same finding appeared earlier. Valid `APPROVE` and `COMMENT` results pass. Missing credentials, malformed output, incomplete major-upgrade evidence or an outdated head prevent an approval. To resolve one of its own threads, the [publisher](../.github/actions/publish-ai-review/reconcile-ai-review.js) verifies the current head, original author, complete conversation, exact source replacement, approval and successful independent checks. Threads with another participant or insufficient evidence stay open. It checks the result after mutation and handles head changes without treating stale feedback as resolved. Writers for the same persona and PR are serialized.

**Alert tracking.** The [alert action](../.github/actions/track-security-alerts/action.yml) reads feeds with RoboCop’s read-only token and uses a separate write token to reconcile issues when publication is enabled. It accounts for every source alert before closing superseded issues. Empty feeds still reconcile existing tickets. [Alert tickets and recovery](#alert-tickets-and-recovery)

The request action accepts four files directly under `RUNNER_TEMP`, named `code-review-context.txt`, `build-review-context.txt`, `security-review-context.txt`, and `security-alerts.json`. Each must be a regular file with a single hard link. The action rejects symbolic links.
