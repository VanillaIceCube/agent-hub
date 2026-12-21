# 🛠️ AgentHub maintenance

<a id="agenthub-maintenance"></a>

<a id="scope-and-ownership"></a>

## 🧭 Scope and ownership

AgentHub owns PR reviews, issue intake and security alert triage. Each caller controls its triggers, credentials and decision to publish. Infrastructure owns the independent scans and the Dependabot merge policy. [Shared CI contracts](https://github.com/VanillaIceCube/infrastructure/blob/main/docs/MAINTENANCE.md#shared-ci-for-applications)

Flag shared changes in the owning repository and identify affected callers before expanding the rollout. [Setup and permissions](SETUP.md) · [File placement](ARCHITECTURE.md)

## 🔎 Reviewers and alert triage

The three PR review workflows and both triage workflows accept `workflow_call`. [Agent roster and workflow files](AGENT_ROSTER.md)

A PR reviewer uses the caller’s repository, PR number and exact head SHA. Callers follow AgentHub’s `main`. Each run loads its code and prompts from the commit GitHub selected for the workflow. The reviewer reads PR source from Git objects in the bare repository at `subject/`. See [Codex review operations](#codex-review-operations) for credential boundaries.

### Alert tickets and recovery

RoboCop [matches alert groups](../agents/robo-cop/triage/scripts/alert-groups.js) using the [feed marker and source references](../agents/robo-cop/triage/scripts/alert-tickets.js) in the ticket body. New tickets start in Backlog, use the Bug type, and receive native Priority, Domain and Size fields. RoboCop sets the configured parent when the issue has none. It preserves existing labels and higher priorities. Critical alerts get P0. High or unknown severities get P1. [Issue field and priority rules](../agents/robo-cop/triage/scripts/alert-planning.js)

For an unset Domain, recognized file paths take precedence. Ties use alert severity, then dependency hints. Applications prefer Backend, Frontend, then Cloud when evidence is equal. Infrastructure prefers Cloud, Backend, then Frontend. Source URLs stay on the issue. RoboCop links overlapping tickets across feeds and replacements before closing a superseded issue. RoboCop can link a closed ticket that GitHub lists as tracking a CodeQL alert. Sister matching still requires two open tickets. Native CodeQL alert-to-issue links use GitHub’s Tracking control.

After local publication, RoboCop checks open tickets across the [six JudeVerse repositories](../agents/robo-cop/triage/scripts/link-security-sisters.js). It verifies the bot author, repository marker and source links against GitHub’s open alerts. A single shared remediation qualifies two tickets for **Related to**. Titles and generated summaries play no part in matching.

- **Dependabot** requires the same GitHub advisory, package and ecosystem. Vulnerability and malware tickets can share a fix.
- **CodeQL** requires the same rule, file path, line and column range, and Git blob at the scanned commit. An owner-filed counterpart such as [Mera #12](https://github.com/VanillaIceCube/mera-mera-no-mi-chest/issues/12) can receive a link when it cites one local CodeQL alert and names its affected path. Its description, fields and lifecycle stay under manual control.

After a partial failure, rerun the same feed. Local reconciliation saves the lifecycle note before closing a ticket. Sister discovery runs even when coverage is unchanged, so it finds late counterparts and skips links already confirmed on both issues. The writer checks both sides again before and after adding a link. Existing links and parents stay in place. [Triage workflow](../.github/workflows/triage-security.yml) · [Ticket fields](TICKETS.md)

<a id="-preview-and-cutover"></a>

### Preview and cutover

Use manual `preview` on an authorized Agent Hub PR and exact CI run. In a caller repository, use its same-repository PR workflow with publication disabled. No publisher token is minted. A preview can incur inference cost. Use the run summary for the candidate verdict and line placements. Alert previews independently validate parent issues and proposed changes.

Preserve caller job names, dependencies and fork exclusions. Verify publisher identity, native review placement, failure handling and [rollback](#codex-review-operations) before enabling each caller. Disabling publication alone leaves inference enabled.

Set `CODEX_TRIAGE_ENABLED=true` and `AGENT_HUB_SECURITY_TRIAGE_ENABLED=true` in each caller that should process alerts. AgentHub’s three alert callers pass the feed name to the same triage workflow and use its RoboCop identity. [Scheduled runs](WORKFLOWS.md#-scheduled-runs) · [Caller credentials](SETUP.md#repository-settings)

## 🧪 Local checks

Run [RoboCop’s triage tests](../agents/robo-cop/tests/triage/) for alert grouping and issue updates. Check [actions](../.github/tests/actions/) and [workflows](../.github/tests/workflows/) for how inputs, permissions and publication fit together. [Fixtures](../.github/tests/fixtures/) · [Run all tests](SETUP.md#-local-development)

<a id="reviewer-actions"></a>

## 🧩 Reviewer actions

| Action | What it does |
| --- | --- |
| [resolve-review](../.github/actions/resolve-review/action.yml) | Checks the trigger, switches, repository, PR and CI run. Manual replies also require the original question and current write permission. |
| [get-pr-diff](../.github/actions/get-pr-diff/action.yml) | Fetches the exact PR base and head without creating a worktree, numbers added lines for review and reports whether the complete source diff fits the budget. |
| [exchange-review](../.github/actions/exchange-review/action.yml) | Posts reserved questions and answers as the assigned App. Sends only verified incoming questions to a specialist. |
| [publish-ai-review](../.github/actions/publish-ai-review/action.yml) | Loads this attempt’s draft and final answers. Checks the [session](../.github/scripts/review-session.js), App, PR base, head, tested commit and usage record before delivering a review or reply. Only the owner can reconcile a thread. |
| [triage-issues](../.github/actions/triage-issues/action.yml) | Routes issue events and gives Clerk Kent scoped access for one issue. |
| [track-security-alerts](../.github/actions/track-security-alerts/action.yml) | Validates the native issue schema, fetches one feed, groups open findings and reconciles the tracking issues. |

## 🔐 Reviewer contract

The calling repository holds the persona’s App private key and a dedicated metering credential. Only the operator gateway holds the upstream model credentials. The evidence job uses read access. A separate target-scoped App token publishes authorized reviews. Treat all PR content, logs, discussion and model output as untrusted.

RoboCop accepts calls to reusable workflows on `main` in VanillaIceCube/infrastructure and VanillaIceCube/agent-hub with their designated credentials. It reviews changes to the workflow implementation, permissions and secret use. Third-party references require a full commit SHA.

**Review checks.** The [registry](../.github/scripts/reviewers.js) supplies the job names that [thread reconciliation](../agents/shared/review/scripts/checks.js) uses to check independent results before resolving a finding. Infrastructure’s [required checks](https://github.com/VanillaIceCube/infrastructure/blob/main/.github/config/required-checks.json) govern merge eligibility. When renaming a job, check both the workflow and its callers.

**Inputs and budgets.** A source diff above 2,000,000 bytes stops before inference. Infrastructure includes every lockfile. The other callers may exclude the generated frontend lockfile with independent scans. The reader serves 12,000-character pages and at most 30 calls. Evidence that cannot fit stays incomplete.

**Alert grouping.** [RoboCop’s grouping rules](../agents/robo-cop/triage/scripts/alert-groups.js) map each finding to an index and three numbers that indicate common cause, component and location. This keeps raw scanner details out of the model task and uploaded input. The worker must partition every index exactly once into at most 25 groups. Missing, duplicate or unknown indices stop the run before any ticket changes. The [publisher](../.github/actions/track-security-alerts/track-security-alerts.js) fetches the feed again, rejects a changed inventory and restores the real source references locally. Grouping has less semantic context than the full advisory. Inspect related but distinct fixes before allowing publication.

**Verdicts and threads.** `REQUEST_CHANGES` fails the check even when the same finding appeared earlier. Valid `APPROVE` and `COMMENT` results pass. Missing credentials, malformed output, incomplete major-upgrade evidence or an outdated head prevent an approval. To resolve one of its own threads, the [reviewer](../agents/shared/review/scripts/threads.js) verifies the current head, original author, complete conversation, exact source replacement, approval and successful [independent checks](../agents/shared/review/scripts/checks.js). Threads with another participant or insufficient evidence stay open. It checks the result after mutation and handles head changes without treating stale feedback as resolved. Writers for the same persona and PR are serialized.

**Shared ticket handling.** Clerk Kent and RoboCop read back the planning values they write and confirm a new parent on the child. They check sister links on both issues across all pages before and after a write. Clerk Kent checks dependencies in both directions.

GitHub can advance a Backlog issue to Todo when assigning a person. Clerk Kent sends Backlog with the first assignment when the project lane is Backlog and the native status is blank or Backlog. New parents and RoboCop alerts request both values at creation. If GitHub omits the assignee on a new alert, RoboCop checks for edits before retrying. Both agents retain the [guard](../agents/shared/triage/scripts/issues.js) that restores Backlog after an unexpected promotion only on an unchanged open issue. [Project settings and verification](https://github.com/VanillaIceCube/infrastructure/blob/main/docs/SETUP.md#judeverse-project-intake)

**Issue intake.** The [intake action](../.github/actions/triage-issues/action.yml) routes events before requesting App access. RoboCop reports skip classification. Generated parents get a lane check. Clerk Kent gathers public candidates from search, recent work and existing children. The [gh-aw workflow](../agents/shared/triage/agent-triage.md) receives the bounded report, candidate records and schema. It returns one decision. The writer checks the report identity, title and body, maps selections to stable issue references and checks live eligibility. An unfamiliar follow-up candidate stops the affected run for fresh evidence. Saved product or legacy feedback plans can skip inference. [Setup and recovery](SETUP.md#github-issue-intake)

**Alert tracking.** The [alert action](../.github/actions/track-security-alerts/action.yml) reads feeds with RoboCop’s read-only token and uses a separate write token to reconcile issues when publication is enabled. It accounts for every source alert before closing superseded issues. Empty feeds still reconcile existing tickets. [Alert tickets and recovery](#alert-tickets-and-recovery)


### CodeQL evidence

The PR caller runs scoped analyzers. A separate `alert-codeql.yml` caller scans the default branch daily. A manual scan with `scan_only` enabled also supplies a baseline. AgentHub additionally scans pushes to `main`. A manual run that only reconciles issues supplies no scan.

For an expected PR skip, RoboCop verifies that language’s baseline. For the standalone missing `on.push` warning from a successful analyzer on the current PR run, it verifies **every applicable language** before marking that warning `informational_pr_caller`. A language omitted because Git confirms it is absent from both PR trees remains out of scope. Other annotations, findings and failed gates retain their own verdicts.

The [collector](../agents/robo-cop/review/scripts/get-security-evidence.js) checks the active workflow’s five most recent default-branch runs and the 100 newest CodeQL analyses. It skips only confirmed reconciliation-only dispatches. The latest scan and applicable analyzer jobs must succeed. The [evaluator](../agents/robo-cop/review/scripts/evaluate-codeql-results.js) matches each upload to the branch, workflow job, language category, environment, scan commit and job time window. It allows 48 hours for the daily schedule and runner delays. A later change to the branch tip does not by itself invalidate a scheduled scan.

If coverage is missing, stale, failed or ambiguous, inspect the reported run and the language’s analysis before retrying. The publisher rejects a RoboCop approval when `approval_eligible` is missing or false. A `COMMENT` can pass Required CI while Dependabot Policy still requires all three native approvals on the exact PR head. After a reviewer change reaches `main`, verify both checks on a fresh authorized Dependabot run. An old run can retain its original reviewer revision.

## Codex review operations

**Activation is gated.** The three [caller workflows](AGENT_ROSTER.md) replace the PR runtime together. They call the same [gh-aw source](../agents/shared/review/agent-review.md) through its compiled lock. Keep the existing public check names. Do not merge the change onto the shared `main` until every affected caller has a coordinated cutover or rollback plan.

### Build and inspect

Use Node 24 and gh-aw v1.4.8. Run these commands from the repository root with the pinned extension available.

```sh
npm ci --prefix .github --ignore-scripts --no-audit --no-fund
npm run compile:agents --prefix .github
npm test --prefix .github
git diff --check
```

The [build command](../.github/scripts/compile-agents.js) compiles the shared Markdown by explicit path. It supplies the previous lock to gh-aw for comparison, embeds the instructions and tools, then places the [review](../.github/workflows/agent-review.lock.yml) and [triage](../.github/workflows/agent-triage.lock.yml) locks in the workflows folder. To use the standalone compiler, append `-- /absolute/path/to/gh-aw` to the npm build command.

Compile again and compare bytes. Review the [review tools](../agents/shared/review/review-tools.md), [task tools](../agents/shared/triage/triage-tools.md), generated YAML, action SHAs, image digests and [.github/aw/actions-lock.json](../.github/aw/actions-lock.json) together. Never hand-edit the lock. [#86](https://github.com/VanillaIceCube/agent-hub/issues/86) owns automated pin refreshes. Run Infrastructure’s workflow lint and permission audit. The companion Infrastructure validator checks each source and lock independently. Ship that validator before adoption. A local layout audit cannot authorize a new write grant. The trusted-base comparison separately requires review of OIDC access on the caller jobs, nested draft calls, activation and conclusion.

The compiler emits activation and conclusion jobs with OIDC write access. The inference job has no App key. Forward only the relevant metering key into each compiled job. [GitHub retains the OIDC requirement](https://github.github.com/gh-aw/reference/cost-management/) for activation and conclusion even without an admission endpoint. The compiler also declares optional GitHub and Copilot secrets. Do not use `secrets: inherit`. Review the generated setup, checkout, GitHub Script, Node, artifact and firewall pins, MCP containers and automatic artifacts at every upgrade. The authored configuration disables OTLP export, shell, CLI proxy and general GitHub tools. Verify generated runtime metrics, artifact visibility, retention and detector behavior in the authorized pilot. The engine step timeout is ten minutes. The compiler allocates additional job overhead. The gateway and delivery deadline enforce elapsed review time separately.

### Caller changes

| Role | Installation App | Metering secret | Required upstream evidence |
| --- | --- | --- | --- |
| Code | 4276219 | `OBI_WAN_REVIEW_KEY` | App callers supply vulnerability and malware results. Agent Hub and Infrastructure have no code-review dependency on those jobs. |
| Security | 4271112 | `ROBOCOP_REVIEW_KEY` | CodeQL coverage, vulnerability and secret results, plus malware where applicable. |
| Build | 4271110 | `LINT_EASTWOOD_REVIEW_KEY` | Lint and test results with bounded failure logs. |

Keep the existing persona-specific App IDs and private keys. Use [Agent Hub CI](../.github/workflows/ci-orchestrator.yml) as the permission example. The reusable call needs contents, checks, statuses, actions, issues and PR reads plus the generated OIDC grant. Security additionally needs security event reads. No PR reviewer receives an OpenAI project key. Never send upstream keys to the gateway as client credentials. The automatic `publish` input defaults to false. [Switches](SETUP.md#agent-switches) are independent. Preserve fork exclusions, eligible Dependabot jobs and the current result aggregation. Reviewers never wait for Required CI or the final Dependabot policy.

For issue intake, pass `CLERK_KENT_TRIAGE_KEY` through Infrastructure’s board caller. For alert feeds, pass `ROBOCOP_TRIAGE_KEY` directly. Both need contents, actions, checks, issues and pull request reads plus `id-token: write` on the calling jobs. Review every OIDC trust relationship before authorizing these jobs. These new grants fail the current trusted-base check. Keep writes disabled. Follow the [coordinated rollout and rollback](https://github.com/VanillaIceCube/infrastructure/blob/main/docs/MAINTENANCE.md#coordinated-workflow-rollout) for both providers and the four application callers.

The [task validator](../.github/scripts/triage-task.js) caps evidence and decisions separately at 64,000 bytes. It binds the digest to repository ID, workflow revision, run, attempt and role. Treat custom artifacts as untrusted even when gh-aw detection succeeds. Verify access to automatic diagnostics before enablement. The generated locks default local metrics collection on. Set `GH_AW_OTEL_METRICS=false` in the caller before any approved pilot. Verify both engine and detector routes with the operator.

### Metering and shutdown

[review-gateway.js](../.github/scripts/review-gateway.js) is a single operator process with a durable SQLite ledger on a local volume. Run only after separate approval behind authenticated HTTPS forwarding to loopback port 8787. Never log authorization headers or request bodies. Set `REVIEW_GATEWAY_HOST` to the approved DNS hostname. Set `REVIEW_POLICY` on the operator host to an access-restricted JSON file outside the checkout. The policy loads on process start.

| Policy property | Required value |
| --- | --- |
| enabled, expires | Boolean authorization and UTC expiry in epoch milliseconds |
| database, project, model | Durable local database path, reviewer project and `gpt-6-luna`. Verify model access, [Codex 0.171.0 release age](https://github.com/openai/codex/releases/tag/rust-v0.171.0), firewall routing, pricing and usage fields first. |
| repositories, modes | Explicit arrays of full repository names and permitted modes. Start with one repository and `preview`. Issue and alert sessions require the separate `triage` mode. |
| keys | Each configured role from `code`, `security`, `build`, `issues` and `alerts` has a separate `gateway` token of 32 or more URL-safe characters and a restricted `openai` key. |
| outputTokens | Positive maximum output including reasoning |
| Each enabled mode | Integer micro-USD values for `ceiling` per request, `perRun`, `perRole` per month across repositories, `day` and `month` across the team. Use the same aggregate caps across modes. |

Choose a conservative request ceiling covering the provider’s maximum possible input, output, cache, reasoning and fees before enabling a policy. The ledger reserves that entire amount under a write transaction. It does not calculate invoices or release unused estimates. Inspect `calls` for measured inputs, cache hits, output, reasoning and unresolved reservations. Reconcile with provider charges and Actions runner and storage reports separately. Missing billing details remain unknown. Restart with an approved policy after reconciliation. Never clear reservations just to retry. The gateway accepts only the configured Responses model, function/custom tools and standard tier. Background mode and external hosted tools are denied. Detector and consultation calls consume the same twelve-call allowance. A duplicate payload, unaccounted call, timeout or expired authorization blocks completion. No automatic top-up or provider fallback.

For emergency shutdown disable inference at the gateway and clear both `CODEX_REVIEWS_ENABLED` and `CODEX_TRIAGE_ENABLED`. Cancel active runs. This fails closed for required reviews. To roll back, restore the previously verified Agent Hub revision and matching caller contracts together, verify the exact head checks and account for writes already delivered. Never leave both publishers active.

### Evidence and optional profiles

- [Evidence preparation](../.github/scripts/prepare-review.js) validates stable repository IDs, same-repository PRs, producing CI run and attempt, merge parents where applicable, and bounded lists. [The reader](../.github/scripts/inspect-review.js) offers an index, numbered diff, current or base file and literal search, tree, shallow history, discussion by key, checks and resources. The model receives discussion bodies on demand. Incomplete or ambiguous required evidence blocks approval.
- `REVIEW_RESOURCES` is an optional JSON array of up to ten operator grants. Each grant needs a lowercase `key`, a `roles` array and a `kind`. A reviewer must be listed explicitly. Duplicate keys within a kind for that reviewer stop preparation. [Resource validation](../.github/scripts/review-resources.js) accepts sibling files by repo, sha and path, issue by number, annotations by exact job, and curated public references by allowlisted url and version. No private query is built from model output. Invalid optional resources are unknown.
- For an artifact grant pin id, name, digest, producer job name, job ID, head, run, attempt, Agent Hub workflow SHA and a single root entry. Confirm producer provenance separately before granting. Only bounded text, log and JSON entries can be read. Inventory alone never proves attribution. For retained diagnostic JSON also bind operation, service, environment and windowMinutes. Require a current observation and expiry, and only the listed aggregate facts. Infrastructure owns the actual probes. No live production shell, database, cloud token, customer data or write API is exposed.
- Manual preview and deep modes can request one [isolated profile](../.github/scripts/review-sandbox.js). Supply an independently approved digest-pinned `REVIEW_SANDBOX_IMAGE` with offline dependencies, Git, tar and non-root `/opt/review/<profile>` launchers. Profiles cover Node, Python, build, lint, Compose config, Nginx and Playwright. Keep the browser, app, accessibility checks, screenshots and synthetic fixtures in scratch space. Return a bounded text summary. No writable host path, host Docker socket, credentials or external network enters the container. A missing launcher or image is a failed check.

### Conversation and pilot

A manual dispatch on main takes a PR number and CI run ID for that same head. Preview cannot publish. Deep review needs its own policy and explicit publication choice. For a human question use `/code`, `/security` or `/build` followed by a one-line question ending in a question mark. Dispatch `reply` with `comment-123` or `inline-123` and explicit publication. The author must still have write access. No automatic comment trigger. A reply cannot deliver a verdict. Limit two replies per PR head and one per question ID.

With collaboration enabled, Obi-Wan, Lint and RoboCop draft concurrently. Each [exchange](../.github/actions/exchange-review/action.yml) publishes the previous answers and any new questions before signalling readiness. The [controller](../.github/scripts/review-comments.js) waits up to 120 seconds per round for the three reviewers on this run and attempt. A slow or unavailable reviewer can miss a question after that wait. All three advance when anyone has a question. Only an addressed specialist with a reservation runs the [gh-aw consultation](../.github/workflows/review-handoff.yml). Empty rounds stop the exchange. The final publisher waits up to 75 seconds for outstanding answers. Polling stops 15 seconds before the original ten-minute deadline.

The team shares three rounds, ten distinct questions, ten answers and six batched specialist runs per PR head. Follow-ups count as questions and must refer to an answer from the preceding round at the same location. A clarification may return to the author. Circular delegation, duplicate questions, automatic restarts and comment triggers are blocked. Every model request, including detection, counts against the original twelve per reviewer session and the spending limits. Rerunning on the same head retains the discussion reservations.

**Finding ownership.** Use `ask` for an opinion. To delegate, use `defer` with the matching path, line and `findingId` from this draft, such as `code-1`. The GitHub App posts the finding, evidence, action, severity and proposed verdict with the question. A specialist must reply with `decision` set to `concern` and `accept` set to that same ID. The [handoff rules](../agents/shared/review/scripts/consultation.js) verify any forwarding chain and move only that finding into the specialist’s formal review. A blocking objection stays blocking. A second finding on the same line stays with its author. An opinion or timeout leaves ownership unchanged. A missing material answer prevents approval and thread resolution. It cannot downgrade a separate objection.

Discussion stays in GitHub comments. Verify the App, original text, revision and PR before using a message. The gateway stores routing metadata, IDs and digests. Short-lived artifacts carry verified context and candidate replies separately by role, attempt and round. An exhausted consultation budget leaves the question unanswered. Invalid reservations or ambiguous delivery stop the affected reviewer for inspection.

After approval, start with Obi-Wan in non-publishing preview. Inspect a clean run, confirmed defect, prior findings, a major upgrade and lockfile-only change. Confirm real costs, detector behavior and rollback. Verify RoboCop’s scanner coverage and Lint Eastwood’s first actionable failure. Exercise a stale push, lost write, absent specialist and edited comment. Then verify native identity, inline placement, one publisher per head, human and Dependabot check names, and Required CI on FullStackTemplate. Verify the same evidence for each caller in the [coordinated six-repository rollout](https://github.com/VanillaIceCube/infrastructure/blob/main/docs/MAINTENANCE.md#coordinated-workflow-rollout). No live checks or rollout are implied by the offline suite.
