# 🏗️ AgentHub architecture

<a id="agenthub-architecture"></a>

AgentHub owns JudeVerse’s code, build, security and bookkeeping reviewers and the workflows that triage security alerts and new GitHub issues. A change to what a reviewer asks, which evidence it reads or what it publishes belongs here. Infrastructure owns the scanners and deterministic CI gates. Each caller owns its triggers, credentials, issues and merge policy. [Workflow contracts](MAINTENANCE.md#-reviewers-and-alert-triage)

<a id="repository-root-and-github-configuration"></a>

## 📁 Repository root and GitHub configuration

| Location | What belongs here |
| --- | --- |
| Repository root | [package.json](../package.json) and [package-lock.json](../package-lock.json) define the Node 24 dependencies for agents, GitHub actions and tests. `README.md` introduces the project, `AGENTS.md` describes contributor responsibilities, `CHANGELOG.md` records changes for readers, and `LICENSE.md` holds the license. Put exclusion patterns for credential files and local dependencies in `.gitignore` and checkout conventions in `.gitattributes`. |
| [.agents/skills/](../.agents/skills/README.md) | Each shared JudeVerse skill has a `SKILL.md` entry point. Implementation and parity share a numbered workspace and use the frontend skills for mockups or live previews. The merge skill releases that workspace after PR review and a scoped ticket audit. The deployment skill follows each target's release workflow and closes tickets after live verification. The frontend skills keep reusable preview files in their own `assets/` folders. |
| [agents/](../agents/) | Each of the [four agents](AGENT_ROSTER.md) owns a `README.md` for maintainers, its prompts, evidence, decisions and tests. All run on Node.js 24. |
| [agents/shared/](../agents/shared/README.md) | Share [model-callable tools](../agents/shared/core/tools/), clients and repository data in `core/`, PR review logic in `review/` and ticket operations in `triage/`. Shared modules receive agent-specific decisions as inputs. |
| [.github/](../.github/) | Workflows and actions control when an agent runs, which credentials it gets and where its results go. `dependabot.yml` sets update ecosystems and schedules. |
| [docs/](./) | Record agent responsibilities in [AGENT_ROSTER.md](AGENT_ROSTER.md), configuration in [SETUP.md](SETUP.md), and issue tracking in [TICKETS.md](TICKETS.md). Put pipeline diagrams in [WORKFLOWS.md](WORKFLOWS.md) and automation upkeep in [MAINTENANCE.md](MAINTENANCE.md). |

Start with the agent’s README to trace a workflow to its prompts, implementation and tests. Use `review/` for pull requests and `triage/` for tickets. Each agent has one `system.md` for its identity, voice and standing rules. Each responsibility keeps its task in `prompts/prompt.md` and JavaScript in `scripts/`. Both RoboCop jobs use the [same identity](../agents/robo-cop/system.md).

Each repository’s CI orchestrator runs seven independent gates, schedules its four [reviewer workflows](WORKFLOWS.md#ai-reviews), then combines their results in Required CI. Reviewers use the current attempt’s upstream results and their own eligibility. The evidence index omits the active workflow’s status and conclusion because they depend on the reviews.

Investigation and publication share the [reviewer registry and revision checks](../.github/scripts/review-context.js). The investigation action calls [shared readers](../agents/shared/README.md#pull-requests) for dependency and auto-merge evidence. It owns the [GitHub evidence collector](../.github/actions/run-ai-review/review-evidence.js) and [artifact reader](../.github/actions/run-ai-review/review-artifacts.js). Keep the reviewer’s permissions and choice of credentials in its workflow.

The [investigation action](../.github/actions/run-ai-review/action.yml) keeps Git objects under `subject/` and `siblings/`. It exports the pinned head and base to a [disposable OpenCode container](../agents/shared/core/scripts/opencode-container.js). Only that container runs proposed code. It has no external network, host checkout, provider key or GitHub token.

The [shared runner](../agents/shared/core/scripts/opencode-runner.js) sends model requests to OpenAI and connects [shared tools](../agents/shared/core/scripts/tool-server.js) over the container's standard streams. It credits an index or patch read only when the next model request includes the matching call ID and the exact page returned by the runner. It takes the verdict from the completed provider response. A separate publishing job verifies the verdict, eligibility, revisions and inline locations before writing as the assigned GitHub App.

The [GitHub client](../agents/shared/core/scripts/github.js) handles requests and errors. [Clerk Kent](../agents/clerk-kent/triage/scripts/triage-issue.js) decides which tickets need triage. The [workflow](../.github/workflows/triage-issues.yml) adds issues to the board with Infrastructure’s shared project script. A separate job checks eligibility before exposing the App and model credentials. The [intake action](../.github/actions/triage-issues/triage-issues.js) authenticates Clerk Kent with Octokit. The [issue access helper](../agents/shared/triage/scripts/issue-app.js) verifies the expected App and limits each installation token to the requested JudeVerse repositories. Each write token covers one public repository or the pair being linked. [RoboCop](../agents/robo-cop/triage/scripts/link-security-sisters.js) identifies missing alert links and returns the affected repositories. The workflow requests write access only for those repositories. Both agents use shared triage to write fields and relationships and read them back from GitHub.

[Triage](../agents/shared/triage/scripts/triage-runner.js) uses the same runner with one offline snapshot of the caller at the event SHA. The CLI can inspect files and request [repository evidence](../agents/shared/core/tools/repository.js). The host validates the final classification or alert groups before the existing ticket code writes to GitHub.

Name a triage entry point for its operation, such as `triage-issue.js` or `sync-security-alerts.js`. Name the supporting files for the part of the issue or alert they handle. [Clerk Kent’s planning rules](../agents/clerk-kent/triage/scripts/issue-planning.js) fill empty fields. [RoboCop’s planning rules](../agents/robo-cop/triage/scripts/alert-planning.js) can also raise a known lower priority for an urgent alert.

Clerk Kent’s [changelog policy](../agents/clerk-kent/README.md#bookkeeping-review) can turn a proposed change request into a passing review. The investigation requires full patch coverage in that case. The publisher applies the policy to the verified PR and validates the resulting verdict against the same upstream gates before delivery.

<a id="workflows-and-prompts"></a>

## 📝 Workflows and prompts

Put each GitHub Actions workflow directly in [.github/workflows/](../.github/workflows/) with a lowercase, hyphenated `.yml` name. Keep the trigger or `workflow_call` contract, permissions, checkout, job dependencies and decisions about when to pass credentials in the workflow. Call a tool directly for a simple command. Package a reusable operation as an action. Keep classification, evidence rules and verdicts with the agent.

The [prompt loader](../agents/shared/core/scripts/prompts.js) reads the agent’s identity and the requested task. The review action combines these with shared review rules in `review.md`. For triage, the identity and task go into `instructions` and the issue or alert data goes into `input`.

| Change | Where to put it |
| --- | --- |
| Reviewer instructions and expected verdict | Edit the task prompt for [Obi-Wan](../agents/obi-wan/review/prompts/), [Lint Eastwood](../agents/lint-eastwood/review/prompts/), [RoboCop](../agents/robo-cop/review/prompts/) or [Clerk Kent](../agents/clerk-kent/review/prompts/). Keep each task consistent with the verdict schema. |
| Shared review instructions | Edit the [common instructions](../agents/shared/review/prompts/prompt.md) for all reviewers. All four also read the [gateway rules](../agents/shared/review/prompts/gateway-rules.md). |
| Shared tools | Add capabilities in [core/tools](../agents/shared/core/tools/) and register them in the task that uses them. |
| Verdict validation | The OpenAI request and the [shared validator](../agents/shared/review/scripts/validate-verdict.js) use the same [verdict schema](../agents/shared/review/config/review.schema.json). |
| Alert triage | [RoboCop](../agents/robo-cop/README.md#alert-triage) groups alerts, maintains tickets and matches sisters across repositories. [triage-security.yml](../.github/workflows/triage-security.yml) selects the feed and supplies read and publication tokens. |
| GitHub issue intake | [Clerk Kent](../agents/clerk-kent/README.md#issue-triage) classifies one eligible issue at a time. The [classifier](../agents/clerk-kent/triage/scripts/classify-issue.js) builds the task from structured JSON and [classification instructions](../agents/clerk-kent/triage/prompts/prompt.md). Each repository calls `triage-issues.yml` directly. The board job uses Infrastructure’s shared project script. [Activation and recovery](SETUP.md#github-issue-intake) |
| When AgentHub runs a feed or its own CI | `alert-codeql.yml`, `alert-malware.yml` and `alert-vulnerability.yml` supply this repo’s schedules and manual entry points. `ci-orchestrator.yml` calls Infrastructure’s lint, test, build and security gates and passes the results to all four reviewers. `ci-auto-merge.yml` calls Infrastructure’s Dependabot policy. Another repository changes its schedule or publication setting in its own caller. |

PR reviewers check out the reusable workflow’s own repository at the exact commit GitHub resolved for `@main` using `job.workflow_repository` and `job.workflow_sha`.

Alert triage uses a feed-scoped read token, matches tickets by source alert references and uses a separate issue-writing token for publication. Cross-repository calls to the shared workflows use `@main`, and third-party actions use reviewed commit SHAs. [Review and publication flow](MAINTENANCE.md#-reviewers-and-alert-triage)

<a id="reusable-actions"></a>

## 🧩 Reusable actions

Create a lowercase, hyphenated folder in [.github/actions/](../.github/actions/) for a reusable step. Declare inputs, outputs and composite steps in `action.yml`. Make the manifest invoke the adjacent `<directory-name>.js` using `GITHUB_ACTION_PATH` for a Node command or the checked-out action module for `actions/github-script`. Keep helpers used by one action beside its entry point. Call the action from its owning workflow or another reachable action.

| Action directory | Implementation responsibility |
| --- | --- |
| [run-ai-review](../.github/actions/run-ai-review/) | Collect evidence, determine eligibility and run one independent review. |
| [publish-ai-review](../.github/actions/publish-ai-review/) | Verify the verdict and added lines on a fresh runner. Format the scorecard, general note and inline tables. Mint a scoped publishing token only for live delivery. |
| [setup-opencode](../.github/actions/setup-opencode/) | Install the pinned CLI and locked dependencies. For triage, archive the caller’s commit without installing its dependencies. |
| [group-security-alerts](../.github/actions/group-security-alerts/) | Run [alert grouping for RoboCop](../agents/robo-cop/triage/scripts/alert-groups.js) through the [triage runner](../agents/shared/triage/scripts/triage-runner.js). |
| [.github/actions/triage-issues/](../.github/actions/triage-issues/) | Check the event first, then give Clerk Kent scoped access for one issue. Octokit signs requests and reuses tokens within each attempt. |
| [.github/actions/track-security-alerts/](../.github/actions/track-security-alerts/) | Pass runner inputs and outputs between [RoboCop](../agents/robo-cop/triage/) and the model request. [Matching and recovery](MAINTENANCE.md#alert-tickets-and-recovery) |

<a id="workflow-scripts-and-tests"></a>

## 🧪 Workflow scripts and tests

| Location | Where to make a change |
| --- | --- |
| [agents/](../agents/) | Mirror each responsibility under `tests/`. For example, [RoboCop](../agents/robo-cop/tests/) has `review/`, `triage/` and `fixtures/`. [Shared tests](../agents/shared/tests/) also have `core/`. |
| [.github/scripts/](../.github/scripts/) | Put utilities used by multiple actions here. The [review context](../.github/scripts/review-context.js) verifies callers and selects the reviewer. |
| [.github/tests/](../.github/tests/) | Use `scripts/` for unit tests and `actions/` and `workflows/` for integration tests. Keep data in the adjacent `fixtures/` directory. |

Use lowercase, hyphenated names. Match each source to one `<name>.test.js` in its group. For example, the [intake action](../.github/tests/actions/triage-issues.test.js) and [intake workflow](../.github/tests/workflows/triage-issues.test.js) have the same test filename in separate directories.

From the repository root, install the locked dependencies with `npm ci --ignore-scripts --no-audit --no-fund` and run `npm test` on Node 24. The PR workflow also lints and audits workflow definitions with Infrastructure’s shared tools. [CI entry point](../.github/workflows/ci-orchestrator.yml)
