# 🏗️ AgentHub architecture

<a id="agenthub-architecture"></a>

AgentHub owns JudeVerse’s code, build and security reviewers and the workflows that triage security alerts and new GitHub issues. A change to what a reviewer asks, which evidence it reads or what it publishes belongs here. Infrastructure owns the scanners and deterministic CI gates. Each caller owns its triggers, credentials, issues and merge policy. [Workflow contracts](MAINTENANCE.md#-reviewers-and-alert-triage)

<a id="repository-root-and-github-configuration"></a>

## 📁 Repository root and GitHub configuration

| Location | What belongs here |
| --- | --- |
| Repository root | `README.md` introduces the project, `AGENTS.md` describes contributor responsibilities, `CHANGELOG.md` records changes for readers, and `LICENSE.md` holds the license. Put exclusion patterns for credential files and local dependencies in `.gitignore` and checkout conventions in `.gitattributes`. |
| [.agents/skills/](../.agents/skills/README.md) | Each shared JudeVerse skill has a `SKILL.md` entry point. Implementation and parity share a numbered workspace and use the frontend skills for mockups or live previews. The merge skill releases that workspace after PR review and a scoped ticket audit. The deployment skill follows each target's release workflow and closes tickets after live verification. The frontend skills keep reusable preview files in their own `assets/` folders. |
| [agents/](../agents/) | Each of the [four agents](AGENT_ROSTER.md) owns a `README.md` for maintainers, a `prompts/persona.md` for its voice, task prompts, evidence, decisions and tests. All run on Node.js 24. |
| [agents/shared/](../agents/shared/README.md) | Share clients and repository data in `core/`, PR review logic in `review/` and ticket operations in `triage/`. Shared modules receive agent-specific decisions as inputs. |
| [.github/](../.github/) | Workflows and actions control when an agent runs, which credentials it gets and where its results go. `dependabot.yml` sets update ecosystems and schedules, and `package.json` with `package-lock.json` defines the locked Node 24 dependencies for issue intake and tests. |
| [docs/](./) | Record agent responsibilities in [AGENT_ROSTER.md](AGENT_ROSTER.md), configuration in [SETUP.md](SETUP.md), and issue tracking in [TICKETS.md](TICKETS.md). Put pipeline diagrams in [WORKFLOWS.md](WORKFLOWS.md) and automation upkeep in [MAINTENANCE.md](MAINTENANCE.md). |

Start with the agent’s README to trace a workflow to its prompts, implementation and tests. Use `review/` for pull requests and `triage/` for tickets. Each responsibility keeps JavaScript in `scripts/` and model instructions in `prompts/`. [RoboCop](../agents/robo-cop/README.md) has both responsibilities and one `tests/` directory.

The [reviewer registry](../.github/scripts/reviewers.js) connects each role to its GitHub App, check name and agent. Follow a PR through these steps.

1. [Resolve review](../.github/actions/resolve-review/action.yml) verifies the PR and CI run, then fetches the base and head into a bare repository. [Evidence preparation](../.github/scripts/prepare-review.js) produces the redacted snapshot for Codex and a separate trusted session for the publisher.
2. The [reader](../.github/scripts/inspect-review.js) returns bounded pages. [Submission](../.github/scripts/submit-review.js) checks the draft and which pages the reviewer read.
3. The optional [handoff workflow](../.github/workflows/review-handoff.yml) exchanges questions through verified GitHub comments. Each question carries its own history and any proposed finding.
4. [Publication](../.github/actions/publish-ai-review/action.yml) checks the draft against the session and current PR, then previews, replies or posts a native review.

For [Dependabot reviews](../agents/obi-wan/README.md#code-review), Obi-Wan includes the vulnerability and malware results supplied by the app workflow. When only the frontend npm lockfile changes, Obi-Wan also verifies the package changes in the bare repository. Infrastructure owns the scanners and merge eligibility.

Each `reviewer.js` defines prerequisites, required evidence, approval checks and review sections. The [shared policy](../agents/shared/core/scripts/policy.js) sets the team’s limits. The [repository registry](../agents/shared/core/scripts/judeverse.js) pairs repository names with GitHub IDs. The [shared verdict code](../agents/shared/review/scripts/verdict.js) places findings on valid lines.

The [GitHub client](../agents/shared/core/scripts/github.js) handles requests and errors. [Clerk Kent](../agents/clerk-kent/triage/scripts/triage-issue.js) decides which tickets need triage. The [workflow](../.github/workflows/triage-issues.yml) checks that decision before exposing the App and model credentials. The [intake action](../.github/actions/triage-issues/triage-issues.js) uses Octokit to request issue access as Clerk Kent discovers related work. Each write token covers one public repository or the pair being linked. [RoboCop](../agents/robo-cop/triage/scripts/link-security-sisters.js) identifies missing alert links and returns the affected repositories. The workflow requests write access only for those repositories. Both agents use shared triage to write fields and relationships and read them back from GitHub.

Name a triage entry point for its operation, such as `triage-issue.js` or `sync-security-alerts.js`. Name the supporting files for the part of the issue or alert they handle. [Clerk Kent’s planning rules](../agents/clerk-kent/triage/scripts/issue-planning.js) fill empty fields. [RoboCop’s planning rules](../agents/robo-cop/triage/scripts/alert-planning.js) can also raise a known lower priority for an urgent alert.

<a id="workflows-and-prompts"></a>

## 📝 Workflows and prompts

Agent Hub owns two GitHub Agentic Workflows. [Review](../agents/shared/review/agent-review.md) investigates PRs. [Triage](../agents/shared/triage/agent-triage.md) handles a bounded public issue, an anonymous alert inventory or a specialist consultation. Both use Codex with the selected persona’s OpenAI key, [hosted web research](MAINTENANCE.md#model-access-and-shutdown) and blocking threat detection. The model can submit one candidate. Trusted jobs verify the evidence and identity before using any write token. [Compilation and approval](MAINTENANCE.md#codex-review-operations)

| Owner | Responsibilities |
| --- | --- |
| Calling repository | Events, concurrency, required check names, specific inputs, secrets and release decisions |
| Infrastructure | [Agent Hub checks](https://github.com/VanillaIceCube/infrastructure/blob/main/.github/scripts/check-agent-hub.js), [Required CI policy](https://github.com/VanillaIceCube/infrastructure/blob/main/.github/scripts/require-ci.js), scanners, board intake, Dependabot and deployments |
| Agent Hub | gh-aw Markdown and executable locks, persona instructions, evidence tools, GitHub comment coordination and trusted App publication |

A reusable workflow runs in its caller’s context. Keep the small caller jobs for stable check names. Only Agent Hub compiles gh-aw. New permissions and secrets must be reviewed through every level of the call chain. [GitHub’s workflow reuse rules](https://docs.github.com/en/actions/reference/workflows-and-actions/reusing-workflow-configurations)

| Change | Where to put it |
| --- | --- |
| Voice and character references | Edit the agent’s `prompts/persona.md`. The [instruction loader](../agents/shared/core/scripts/instructions.js) combines it with [shared voice guidance](../agents/shared/core/prompts/voice.md) and the instructions for the current task. Keep ticket fields factual and alert groups numeric. |
| Specialist answers | The [consultation prompt](../agents/shared/review/prompts/consultation.md) defines the reply. [Shared handoff rules](../agents/shared/review/scripts/consultation.js) verify the exact finding. The [GitHub adapter](../.github/scripts/review-comments.js) authenticates comments and checks that the head is current. |
| Reviewer instructions and expected verdict | Edit `review/prompts/review.md` under each agent and the [common output contract](../agents/shared/review/prompts/review.md). |
| Shared review instructions | All reviewers receive the [thread](../agents/shared/review/prompts/thread-rules.md) and [gateway](../agents/shared/review/prompts/gateway-rules.md) rules. The [MCP definitions](../agents/shared/review/review-tools.md) expose only evidence and draft submission. |
| Alert triage | [RoboCop](../agents/robo-cop/README.md#alert-triage) groups alerts, maintains tickets and matches sisters across repositories. [triage-security.yml](../.github/workflows/triage-security.yml) selects the feed and supplies read and publication tokens. |
| GitHub issue intake | [Clerk Kent](../agents/clerk-kent/README.md#issue-triage) classifies one eligible issue at a time. The [classifier](../agents/clerk-kent/triage/scripts/classify-issue.js) builds the structured input and validates the result against the schema in Clerk Kent’s [triage instructions](../agents/clerk-kent/triage/prompts/system.md). Infrastructure manages the board and calls the workflow. [Activation and recovery](SETUP.md#github-issue-intake) |
| When AgentHub runs a feed or its own CI | `alert-codeql.yml`, `alert-malware.yml` and `alert-vulnerability.yml` supply this repo’s schedules and manual entry points. `ci-orchestrator.yml` runs this repo’s checks and collects their results. `ci-auto-merge.yml` calls Infrastructure’s Dependabot policy. Another repository changes its schedule or publication setting in its own caller. |

PR reviewers check out the reusable workflow’s own repository at the exact commit GitHub resolved for `@main` using `job.workflow_repository` and `job.workflow_sha`.

Each PR reviewer fetches the caller’s exact PR base and head into a bare Git repository at `subject/` with the read-only workflow token before creating reviewer App tokens. The reviewer reads the proposed source and discussion as data. Each persona has its own App identity, credentials and historical review markers. Manual preview writes a verdict to the run summary. When publication is enabled, a separate token writes the review after the publisher checks the current head. Alert triage uses a feed-scoped read token, matches tickets by source alert references and uses a separate issue-writing token for publication. Cross-repository calls to the shared workflows use `@main`, and third-party actions use reviewed commit SHAs. [Review and publication flow](MAINTENANCE.md#-reviewers-and-alert-triage)

<a id="reusable-actions"></a>

## 🧩 Reusable actions

Create a lowercase, hyphenated folder in [.github/actions/](../.github/actions/) for a reusable step. Declare inputs, outputs and composite steps in `action.yml`. Make the manifest invoke the adjacent `<directory-name>.js` using `GITHUB_ACTION_PATH` for a Node command or the checked-out action module for `actions/github-script`. Keep helpers used by one action beside its entry point. Call the action from its owning workflow or another reachable action.

| Action directory | Implementation responsibility |
| --- | --- |
| [.github/actions/get-pr-diff/](../.github/actions/get-pr-diff/) | Fetch the exact Git objects and report the diff size and budget. The [diff reader](../agents/shared/review/scripts/diff.js) selects and numbers the lines reviewers see. |
| [.github/actions/publish-ai-review/](../.github/actions/publish-ai-review/) | Check the current head and reviewer identity, then preview or publish the [verdict](../agents/shared/review/scripts/verdict.js). RoboCop approvals require [verified CodeQL evidence](MAINTENANCE.md#codeql-evidence). [Thread reconciliation](../agents/shared/review/scripts/threads.js) checks the evidence before resolving a finding. |
| [.github/actions/triage-issues/](../.github/actions/triage-issues/) | Check the event first, then give Clerk Kent scoped access for one issue. Octokit signs requests and reuses tokens within each attempt. |
| [.github/actions/track-security-alerts/](../.github/actions/track-security-alerts/) | Pass runner inputs and outputs between [RoboCop](../agents/robo-cop/triage/) and the validated gh-aw decision. [Matching and recovery](MAINTENANCE.md#alert-tickets-and-recovery) |

<a id="workflow-scripts-and-tests"></a>

## 🧪 Workflow scripts and tests

| Location | Where to make a change |
| --- | --- |
| [agents/](../agents/) | Mirror each responsibility under `tests/`. For example, [RoboCop](../agents/robo-cop/tests/) has `review/`, `triage/` and `fixtures/`. [Shared tests](../agents/shared/tests/) also have `core/`. |
| [.github/scripts/](../.github/scripts/) | Share the reviewer registry, evidence reader, [session controller](../.github/scripts/review-session.js) and [comment coordination](../.github/scripts/review-comments.js) between the three callers. |
| [.github/tests/](../.github/tests/) | Use `scripts/` for unit tests and `actions/` and `workflows/` for integration tests. Keep data in the adjacent `fixtures/` directory. |

Use lowercase, hyphenated names. Match each source to one `<name>.test.js` in its group. For example, the [intake action](../.github/tests/actions/triage-issues.test.js) and [intake workflow](../.github/tests/workflows/triage-issues.test.js) have the same test filename in separate directories.

From the repository root, install the locked dependencies with `npm ci --prefix .github --ignore-scripts --no-audit --no-fund` and run `npm test --prefix .github` on Node 24. The PR workflow also lints and audits workflow definitions with Infrastructure’s shared tools. [CI entry point](../.github/workflows/ci-orchestrator.yml)
