# 🏗️ AgentHub architecture

<a id="agenthub-architecture"></a>

AgentHub owns JudeVerse’s code, build and security reviewers and the workflows that triage security alerts and new GitHub issues. A change to what a reviewer asks, which evidence it reads or what it publishes belongs here. Infrastructure owns the scanners and deterministic CI gates. Each caller owns its triggers, credentials, issues and merge policy. [Workflow contracts](MAINTENANCE.md#-reviewers-and-alert-triage)

<a id="repository-root-and-github-configuration"></a>

## 📁 Repository root and GitHub configuration

| Location | What belongs here |
| --- | --- |
| Repository root | `README.md` introduces the project, `AGENTS.md` describes contributor responsibilities, `CHANGELOG.md` records changes for readers, and `LICENSE.md` holds the license. Put exclusion patterns for credential files and local dependencies in `.gitignore` and checkout conventions in `.gitattributes`. |
| [.agents/skills/](../.agents/skills/README.md) | Each shared JudeVerse skill has a `SKILL.md` entry point. Implementation and parity share a numbered workspace and use the frontend skills for mockups or live previews. The merge skill releases that workspace after PR review and a scoped ticket audit. The deployment skill follows each target's release workflow and closes tickets after live verification. The frontend skills keep reusable preview files in their own `assets/` folders. |
| [agents/](../agents/) | All four agents run on Node.js 24. Each agent owns its prompts, evidence, decisions and tests. |
| [agents/shared/](../agents/shared/) | Use [core/](../agents/shared/core/scripts/) for GitHub, OpenAI and the repository list. Use [review/](../agents/shared/review/) for common review logic and [triage/](../agents/shared/triage/) for [issue references and defaults](../agents/shared/triage/scripts/issues.js), [planning fields](../agents/shared/triage/scripts/fields.js), [parent attachments](../agents/shared/triage/scripts/parents.js) and [sister links and dependencies](../agents/shared/triage/scripts/links.js). |
| [.github/](../.github/) | Workflows and actions control when an agent runs, which credentials it gets and where its results go. `dependabot.yml` sets update ecosystems and schedules, and `package.json` with `package-lock.json` defines the locked Node 24 dependencies for issue intake and tests. |
| [docs/](./) | Record agent responsibilities in [AGENT_ROSTER.md](AGENT_ROSTER.md), configuration in [SETUP.md](SETUP.md), and issue tracking in [TICKETS.md](TICKETS.md). Put pipeline diagrams in [WORKFLOWS.md](WORKFLOWS.md) and automation upkeep in [MAINTENANCE.md](MAINTENANCE.md). |

Each agent has a `review/` directory for pull requests, a `triage/` directory for tickets, or both. Every responsibility keeps JavaScript in `scripts/` and any Markdown instructions in `prompts/`. The same convention applies under `shared/`. [RoboCop](../agents/robo-cop/) shows both responsibilities sharing one `tests/` directory.

The [reviewer registry](../.github/scripts/reviewers.js) pairs each trusted input file with a prompt directory. For PRs it also supplies the reviewer and GitHub job names. The [context action](../.github/actions/write-review-context/action.yml) calls the [shared context writer](../agents/shared/review/scripts/context.js). Each reviewer’s `context.js` supplies evidence, then the writer appends prior reviews and the numbered diff.

Each `reviewer.js` owns its display name, review sections and incomplete-review message. [Obi-Wan](../agents/obi-wan/review/scripts/reviewer.js) validates the major-upgrade brief. [RoboCop](../agents/robo-cop/review/scripts/reviewer.js) requires verified CodeQL evidence for approval. [Lint Eastwood](../agents/lint-eastwood/review/scripts/reviewer.js) reports on build and test results. The [shared verdict code](../agents/shared/review/scripts/verdict.js) checks the common response format and places comments. It takes the reviewer as input so it never imports an individual agent.

The [GitHub client](../agents/shared/core/scripts/github.js) handles requests and errors. [Clerk Kent](../agents/clerk-kent/triage/scripts/triage-issue.js) decides which tickets need triage. The [workflow](../.github/workflows/triage-issues.yml) checks that decision before exposing the App and model credentials. The [intake action](../.github/actions/triage-issues/triage-issues.js) uses Octokit to request issue access as Clerk Kent discovers related work. Each write token covers one public repository or the pair being linked. [RoboCop](../agents/robo-cop/triage/scripts/link-security-sisters.js) identifies missing alert links and returns the affected repositories. The workflow requests write access only for those repositories. Both agents use shared triage to write fields and relationships and read them back from GitHub.

Name a triage entry point for its operation, such as `triage-issue.js` or `sync-security-alerts.js`. Name the supporting files for the part of the issue or alert they handle. [Clerk Kent’s planning rules](../agents/clerk-kent/triage/scripts/issue-planning.js) fill empty fields. [RoboCop’s planning rules](../agents/robo-cop/triage/scripts/alert-planning.js) can also raise a known lower priority for an urgent alert.

<a id="workflows-and-prompts"></a>

## 📝 Workflows and prompts

Put each GitHub Actions workflow directly in [.github/workflows/](../.github/workflows/) with a lowercase, hyphenated `.yml` name. Keep the trigger or `workflow_call` contract, permissions, checkout, job dependencies and decisions about when to pass credentials in the workflow. Call a tool directly for a simple command. Package a reusable operation as an action. Keep classification, evidence rules and verdicts with the agent.

| Change | Where to put it |
| --- | --- |
| Reviewer instructions and expected verdict | Edit `system.md` for the role and `prompt.md` for the task in [Obi-Wan](../agents/obi-wan/review/prompts/), [Lint Eastwood](../agents/lint-eastwood/review/prompts/) or [RoboCop review](../agents/robo-cop/review/prompts/). Keep the output format in sync with the publisher. |
| Shared review instructions | All three reviewers use the [thread rules](../agents/shared/review/prompts/thread-rules.md). Obi-Wan and RoboCop also use the [gateway rules](../agents/shared/review/prompts/gateway-rules.md). The [request code](../agents/shared/review/scripts/request.js) fills `{thread_rules}` and `{gateway_rules}` before it adds the caller’s evidence. |
| Alert triage | [RoboCop](../agents/robo-cop/triage/scripts/sync-security-alerts.js) owns the [grouping prompt](../agents/robo-cop/triage/prompts/), [feed collection](../agents/robo-cop/triage/scripts/collect-alerts.js), [group matching](../agents/robo-cop/triage/scripts/alert-groups.js), [ticket markers](../agents/robo-cop/triage/scripts/alert-tickets.js), [ticket lifecycle](../agents/robo-cop/triage/scripts/alert-lifecycle.js) and [sister matching](../agents/robo-cop/triage/scripts/link-security-sisters.js). [triage-security.yml](../.github/workflows/triage-security.yml) selects the feed and mints the read and publication tokens. |
| GitHub issue intake | [Clerk Kent](../agents/clerk-kent/triage/scripts/triage-issue.js) handles one authenticated GitHub issue at a time. [Candidate search](../agents/clerk-kent/triage/scripts/issue-candidates.js) supplies related issues. The [classifier](../agents/clerk-kent/triage/scripts/classify-issue.js) sends them as structured JSON with the [system instructions](../agents/clerk-kent/triage/prompts/system.md) and validates the returned plan. [Relationship rules](../agents/clerk-kent/triage/scripts/link-related-issues.js) decide which links to request. Infrastructure owns project status and calls the reusable workflow. Each repo supplies a dedicated Clerk Kent key in its reviewer project. The Django apps publish feedback and return its GitHub link. [Activation and recovery](SETUP.md#github-issue-intake) |
| When AgentHub runs a feed or its own CI | `alert-codeql.yml`, `alert-malware.yml` and `alert-vulnerability.yml` supply this repo’s schedules and manual entry points. `ci-orchestrator.yml` runs this repo’s checks and collects their results. `ci-auto-merge.yml` calls Infrastructure’s Dependabot policy. Another repository changes its schedule or publication setting in its own caller. |

For a PR review, the workflow checks out `VanillaIceCube/agent-hub` at `refs/heads/main` at the workspace root. The [revision action](../.github/actions/select-review-revision/) verifies that `job.workflow_sha` is reachable from that checkout, then switches to the exact workflow commit. The workflow fetches the caller’s exact PR base and head into a bare Git repository at `subject/` with the read-only workflow token before creating reviewer App tokens. The reviewer reads the proposed source and discussion as data. Each persona has its own App identity, credentials, budget and historical review markers. The default preview writes a verdict to the run summary. When publication is enabled, a separate token writes the review after the publisher checks the current head. Alert triage uses a feed-scoped read token, matches tickets by source alert references and uses a separate issue-writing token for publication. Cross-repository calls to the shared workflows use `@main`, and third-party actions use reviewed commit SHAs. [Review and publication flow](MAINTENANCE.md#-reviewers-and-alert-triage)

<a id="reusable-actions"></a>

## 🧩 Reusable actions

Create a lowercase, hyphenated folder in [.github/actions/](../.github/actions/) for a reusable step. Declare inputs, outputs and composite steps in `action.yml`. Make the manifest invoke the adjacent `<directory-name>.js` using `GITHUB_ACTION_PATH` for a Node command or the checked-out action module for `actions/github-script`. Keep helpers used by one action beside its entry point. Call the action from its owning workflow or another reachable action.

| Action directory | Implementation responsibility |
| --- | --- |
| [.github/actions/select-review-revision/](../.github/actions/select-review-revision/) | Verify the workflow commit is on Agent Hub’s main branch and select it before reading evidence or creating reviewer tokens. |
| [.github/actions/get-pr-diff/](../.github/actions/get-pr-diff/) | Fetch the exact Git objects and report the diff size and budget. The [diff reader](../agents/shared/review/scripts/diff.js) selects and numbers the lines reviewers see. |
| [.github/actions/get-prior-ai-reviews/](../.github/actions/get-prior-ai-reviews/) | Pass the authenticated App identity to the [discussion collector](../agents/shared/review/scripts/discussion.js) and save the result for the reviewer. |
| [.github/actions/write-review-context/](../.github/actions/write-review-context/) | Combine agent evidence, prior discussion and the numbered diff. Only code review runs inside `subject/` to read the PR Git objects. |
| [.github/actions/request-ai-response/](../.github/actions/request-ai-response/) | Supply credentials and record usage and outputs. The [request policy](../agents/shared/review/scripts/request.js) expands trusted prompts and validates model settings. |
| [.github/actions/publish-ai-review/](../.github/actions/publish-ai-review/) | Check the current head and reviewer identity, then preview or publish the [verdict](../agents/shared/review/scripts/verdict.js). RoboCop approvals require [verified CodeQL evidence](MAINTENANCE.md#codeql-evidence). [Thread reconciliation](../agents/shared/review/scripts/threads.js) checks the evidence before resolving a finding. |
| [.github/actions/triage-issues/](../.github/actions/triage-issues/) | Check the event first, then give Clerk Kent scoped access for one issue. Octokit signs requests and reuses tokens within each attempt. |
| [.github/actions/track-security-alerts/](../.github/actions/track-security-alerts/) | Pass runner inputs and outputs between [RoboCop](../agents/robo-cop/triage/) and the model request. [Matching and recovery](MAINTENANCE.md#alert-tickets-and-recovery) |

<a id="workflow-scripts-and-tests"></a>

## 🧪 Workflow scripts and tests

| Location | Where to make a change |
| --- | --- |
| [agents/](../agents/) | Mirror each responsibility under `tests/`. For example, [RoboCop](../agents/robo-cop/tests/) has `review/`, `triage/` and `fixtures/`. [Shared tests](../agents/shared/tests/) also have `core/`. |
| [.github/scripts/](../.github/scripts/) | Put utilities used by multiple actions here. The [reviewer registry](../.github/scripts/reviewers.js) serves context assembly, requests and publication. |
| [.github/tests/](../.github/tests/) | Use `scripts/` for unit tests and `actions/` and `workflows/` for integration tests. Keep data in the adjacent `fixtures/` directory. |

Use lowercase, hyphenated names. Match each source to one `<name>.test.js` in its group. For example, the [intake action](../.github/tests/actions/triage-issues.test.js) and [intake workflow](../.github/tests/workflows/triage-issues.test.js) have the same test filename in separate directories.

From the repository root, install the locked dependencies with `npm ci --prefix .github --ignore-scripts --no-audit --no-fund` and run `npm test --prefix .github` on Node 24. The PR workflow also lints and audits workflow definitions with Infrastructure’s shared tools. [CI entry point](../.github/workflows/ci-orchestrator.yml)
