# 🛠️ AgentHub maintenance

<a id="agenthub-maintenance"></a>

<a id="scope-and-ownership"></a>

## 🧭 Scope and ownership

AgentHub owns PR reviews, issue intake and security alert triage. Each caller controls its triggers, credentials and decision to publish. Infrastructure owns the independent scans and the Dependabot merge policy. [Shared CI contracts](https://github.com/VanillaIceCube/infrastructure/blob/main/docs/MAINTENANCE.md#shared-ci-for-applications)

Flag shared changes in the owning repository and identify affected callers before expanding the rollout. [Setup and permissions](SETUP.md) · [File placement](ARCHITECTURE.md)

## 🔎 Reviewers and alert triage

The four PR review workflows and both triage workflows accept `workflow_call`. [Agent roster and workflow files](AGENT_ROSTER.md)

A PR reviewer uses the caller’s repository, PR number and exact head SHA. Callers follow AgentHub’s `main`. Each run loads its code and prompts from the commit GitHub selected for the workflow. The reviewer reads PR source from Git objects in the bare repository at `subject/`. Keep each persona’s GitHub App and OpenAI credentials in the caller. The [caller settings](SETUP.md#agent-switches) select the model and effort.

### Alert tickets and recovery

RoboCop [matches alert groups](../agents/robo-cop/triage/scripts/alert-groups.js) using the [feed marker and source references](../agents/robo-cop/triage/scripts/alert-tickets.js) in the ticket body. New tickets start in Backlog, use the Bug type, and receive native Priority, Domain and Size fields. RoboCop sets the configured parent when the issue has none. It preserves existing labels and higher priorities. Critical alerts get P0. High or unknown severities get P1. [Issue field and priority rules](../agents/robo-cop/triage/scripts/alert-planning.js)

For an unset Domain, recognized file paths take precedence. Ties use alert severity, then dependency hints. Applications prefer Backend, Frontend, then Cloud when evidence is equal. Infrastructure prefers Cloud, Backend, then Frontend. Source URLs stay on the issue. RoboCop links overlapping tickets across feeds and replacements before closing a superseded issue. RoboCop can link a closed ticket that GitHub lists as tracking a CodeQL alert. Sister matching still requires two open tickets. Native CodeQL alert-to-issue links use GitHub’s Tracking control.

After local publication, RoboCop checks open tickets across the [six JudeVerse repositories](../agents/robo-cop/triage/scripts/link-security-sisters.js). It verifies the bot author, repository marker and source links against GitHub’s open alerts. A single shared remediation qualifies two tickets for **Related to**. Titles and generated summaries play no part in matching.

- **Dependabot** requires the same GitHub advisory, package and ecosystem. Vulnerability and malware tickets can share a fix.
- **CodeQL** requires the same rule, file path, line and column range, and Git blob at the scanned commit. An owner-filed counterpart such as [Mera #12](https://github.com/VanillaIceCube/mera-mera-no-mi-chest/issues/12) can receive a link when it cites one local CodeQL alert and names its affected path. Its description, fields and lifecycle stay under manual control.

After a partial failure, rerun the same feed. Local reconciliation saves the lifecycle note before closing a ticket. Sister discovery runs even when coverage is unchanged, so it finds late counterparts and skips links already confirmed on both issues. The writer checks both sides again before and after adding a link. Existing links and parents stay in place. [Triage workflow](../.github/workflows/triage-security.yml) · [Ticket fields](TICKETS.md)

### Reviewer rollout

All six orchestrators call the [four reviewers](WORKFLOWS.md#ai-reviews) on AgentHub’s `main`. Configure the [caller variables](SETUP.md#agent-switches) in each repository. Set `AGENT_HUB_PR_REVIEW_ENABLED=true` when ready to publish. The orchestrator passes `publish: true` only for enabled, same-repository PRs. A direct call without publication authorization skips both jobs.

On a fresh PR head, check all four reviewer names, App identities, verdicts and the Required CI result. Compare duration, API usage and review quality. Repeating a review can post another verdict. To stop reviews, disable the switch and verify a new run skips the reviewers while still enforcing every ordinary gate. Check required contexts on GitHub before relying on this for merges.

To roll back the runtime, pause reviews in the affected callers and revert the shared OpenCode migration in AgentHub. Verify all four native reviews on a fresh head before resuming wider use. Pausing PR reviews leaves triage running.

Security alert workflows have a separate `publish` input. When security triage is enabled, a read-only alert run can still use the model and report proposed ticket changes without writing them.

The [triage switch](SETUP.md#agent-switches) controls both issue classification and alert ticket updates. AgentHub’s three alert callers pass the feed name to the same triage workflow and use its RoboCop identity. [Scheduled runs](WORKFLOWS.md#-scheduled-runs) · [Caller credentials](SETUP.md#repository-settings)

## 🧪 Local checks

Run [RoboCop’s triage tests](../agents/robo-cop/tests/triage/) for alert grouping and issue updates. Check [actions](../.github/tests/actions/) and [workflows](../.github/tests/workflows/) for how inputs, permissions and publication fit together. [Fixtures](../.github/tests/fixtures/) · [Run all tests](SETUP.md#-local-development)

<a id="reviewer-actions"></a>

## 🧩 Reviewer actions

| Action | What it does |
| --- | --- |
| [setup-opencode](../.github/actions/setup-opencode/action.yml) | Install the shared OpenCode runtime and prepare the caller snapshot for triage. |
| [run-ai-review](../.github/actions/run-ai-review/action.yml) | Collect evidence and run one isolated PR investigation. |
| [publish-ai-review](../.github/actions/publish-ai-review/action.yml) | Use the [shared verdict validator](../agents/shared/review/scripts/validate-verdict.js), check revisions and added lines, then summarize and optionally publish the review. |
| [group-security-alerts](../.github/actions/group-security-alerts/action.yml) | Handle security alert grouping for RoboCop. |
| [triage-issues](../.github/actions/triage-issues/action.yml) | Routes issue events and gives Clerk Kent scoped access for one issue. |
| [track-security-alerts](../.github/actions/track-security-alerts/action.yml) | Validates the native issue schema, fetches one feed, groups open findings and reconciles the tracking issues. |

## 🔐 Reviewer contract

The investigation uses the caller’s read token and one model key. Its GitHub App private key is supplied only to the separate live publishing job. Each role runs independently.

RoboCop accepts calls to reusable workflows on `main` in VanillaIceCube/infrastructure and VanillaIceCube/agent-hub with their designated credentials. It reviews changes to the workflow implementation, permissions and secret use. Third-party references require a full commit SHA.

**Review checks.** The [shared action](../.github/actions/run-ai-review/action.yml) prepares the current head, base, run and attempt. Every reviewer can inspect the filtered reports. The [review schema](../agents/shared/review/config/review.schema.json) defines four [verdicts](WORKFLOWS.md#ai-reviews). Both `APPROVE` and `COMMENT` require the reviewer’s eligibility checks to pass. Lint Eastwood requires successful lint, tests and Build with a verified scope. The preparation step supplies trusted gate statuses. The publisher keeps the agent’s explanation when the status agrees and uses the gate result when it differs. RoboCop requires verified CodeQL coverage and successful vulnerability, malware and secret scans in every repository.

Each reviewer’s `reviewer.js` defines the scorecard rows in prompt order and its icons. The [publisher](../.github/actions/publish-ai-review/format-review.js) numbers inline findings in submission order. A finding’s one-based `check` selects its scorecard row. Use null when no row applies. Inline findings require a verified added line. Only reviewers with `allowBodyFindings` can cite missing requirements or unchanged passages in the review body. Each such finding needs a row number. Only the publisher reports [verified bookkeeping updates](../agents/clerk-kent/README.md#bookkeeping-review). General suggestions stay in the review body. Reviewers never read prior reviews, reply or update threads.

All four reviewers can inspect major Dependabot releases and applicable auto-merge checks. If the Dependabot metadata step fails or a required auto-merge lookup fails, Obi-Wan stops and the others see the evidence gap. Only Obi-Wan must supply a sourced recommendation for major upgrades.

**Reproduction.** OpenCode starts in a clean directory with the PR head in `repo/` and its base in `base/`. A separate installer receives only the base npm manifests and runs with lifecycle scripts disabled. Both copies use those dependencies when available. A different lockfile or missing runtime can invalidate a local reproduction. Use the original Git and CI evidence for the verdict. The container and its edits are discarded on exit.

**Budget.** Each reviewer uses the configured model and effort through the Responses API. A session has 20 minutes and 48 model requests, with up to 8,192 output tokens per response. A failed model request stops the session. There is no fallback provider.

**Usage.** The `Review usage` log records requests, tokens, elapsed milliseconds, tool counts and patch coverage. It includes usage reported on incomplete or failed responses. A token total is `null` if any request omitted that measurement. Cached tokens are part of the input total. The log drops OpenCode’s `jv_` prefix. Compare `get_diff` and `read_evidence` calls with `shell` and `patch` requests to see how the reviewer investigated. Search attempts appear under `search_web`. Search tokens are logged separately.

Each search uses the same model and effort in a separate request with one hosted search call at most and a 2,048-token output limit. The search request includes the free-form query and omits the review history. The [review prompt](../agents/shared/review/prompts/prompt.md) tells reviewers to exclude private data. Neither tool can reliably identify private text in a query. Confirm actual charges in the reviewer’s API project, including hosted search.

**Triage sessions.** [Setup](../.github/actions/setup-opencode/) fetches the caller’s event SHA into a bare repository. OpenCode receives the archived files under `repo/` and can request read-only evidence for that repository. Clerk Kent allows 4,096 output tokens per turn and RoboCop allows 16,000 for grouped alerts. Both use a four-minute session timeout and at most 48 turns. The [usage summary](../agents/shared/triage/scripts/triage-runner.js) totals all model turns, including incomplete responses. `session_duration_ms` covers the full OpenCode session. A missing measurement leaves its total unknown. Check the caller’s OpenAI project for billed usage.

**Shared ticket handling.** Clerk Kent and RoboCop read back the planning values they write and confirm a new parent on the child. They check sister links on both issues across all pages before and after a write. Clerk Kent checks dependencies in both directions.

GitHub can advance a Backlog issue to Todo when assigning a person. Clerk Kent sends Backlog with the first assignment when the project lane is Backlog and the native status is blank or Backlog. New parents and RoboCop alerts request both values at creation. If GitHub omits the assignee on a new alert, RoboCop checks for edits before retrying. Both agents retain the [guard](../agents/shared/triage/scripts/issues.js) that restores Backlog after an unexpected promotion only on an unchanged open issue. [Project settings and verification](https://github.com/VanillaIceCube/infrastructure/blob/main/docs/SETUP.md#judeverse-project-intake)

**Issue intake.** The [Clerk Kent workflow](../.github/workflows/triage-issues.yml) uses only the project token to add opened and reopened issues to JudeVerse. Classification can be disabled independently. For new issues with classification enabled, the [intake action](../.github/actions/triage-issues/action.yml) checks the author and labels with `operation: route`. Only eligible issues and manual requests reach `operation: triage`. The action installs locked production dependencies with lifecycle scripts disabled before passing App and OpenAI credentials to the intake script. RoboCop reports skip triage. For a generated parent, the action asks Infrastructure to verify the project lane against the native status. For an eligible report, [Clerk Kent](../agents/clerk-kent/triage/scripts/triage-issue.js) sends one issue and a bounded list of public candidates using its own key and the source repository’s reviewer project. It uses its own structured response format. [Setup and recovery](SETUP.md#github-issue-intake)

**Alert tracking.** The [alert action](../.github/actions/track-security-alerts/action.yml) reads feeds with RoboCop’s read-only token and uses a separate write token to reconcile issues when publication is enabled. It accounts for every source alert before closing superseded issues. Empty feeds still reconcile existing tickets. [Alert tickets and recovery](#alert-tickets-and-recovery)

The alert request action accepts only `security-alerts.json` directly under `RUNNER_TEMP`. It must be a regular file with a single hard link.

### CodeQL evidence

CI and full scans share Infrastructure’s `gate-codeql.yml`. The PR caller runs scoped analyzers. A separate `alert-codeql.yml` caller scans the default branch daily. A manual scan with `scan_only` enabled also supplies a baseline. AgentHub additionally scans pushes to `main`. A manual run that only reconciles issues supplies no scan.

For an expected PR skip, RoboCop verifies that language’s baseline. For the standalone missing `on.push` warning from a successful analyzer on the current PR run, it verifies **every applicable language** before marking that warning `informational_pr_caller`. A language omitted because Git confirms it is absent from both PR trees remains out of scope. Other annotations, findings and failed gates retain their own verdicts.

The [collector](../agents/shared/review/scripts/get-security-evidence.js) checks the active workflow’s five most recent default-branch runs and the 100 newest CodeQL analyses. It skips only confirmed reconciliation-only dispatches. The latest scan and applicable analyzer jobs must succeed. The [evaluator](../agents/shared/review/scripts/evaluate-codeql-results.js) matches each upload to the branch, workflow job, language category, environment, scan commit and job time window. It allows 48 hours for the daily schedule and runner delays. A later change to the branch tip does not by itself invalidate a scheduled scan.

If coverage is missing, stale, failed or ambiguous, inspect the reported run and the language’s analysis before retrying. The publisher rejects a RoboCop approval when `approval_eligible` is missing or false. Check the job summary for the reviewer’s explanation of an incomplete verdict. After a reviewer change reaches `main`, verify the [review verdicts](WORKFLOWS.md#ai-reviews) and Dependabot Policy on a fresh authorized run. An old run can retain its original reviewer revision.
