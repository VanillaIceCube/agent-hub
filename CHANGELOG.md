# Changelog

All notable changes to this project are documented in this file.

## 2026-12-20

### Added

- Reviewers and triage agents can consult public documentation, release notes and advisories through a shared web search policy.
- Reviewers can inspect evidence by page, exchange questions in GitHub comments and reply to an authorized human by manual dispatch. Operators can run a fixed offline test profile.
- Each agent keeps its own voice in `prompts/persona.md`. Structured issue fields and alert groups stay factual.

### Fixed

- Agent Hub checks for stale agent workflows when reviewing a PR. The compiled workflows no longer look for Markdown beside the YAML during activation.
- Reviewers accept queued CI runs when the attempt, commits and jobs match the PR.
- Reviewers use Agent Hub’s workflow lint result when resolving threads and leave the downstream Dependabot Policy check to run after CI.
- Disabling automatic review publication now stops the required reviewers before inference. Manual preview remains available.
- Publication rejects a changed PR base or mismatched tested commit. A specialist must accept the exact finding to take ownership. An unanswered question blocks approval without downgrading an objection.
- Lint Eastwood separates lint and test logs from a combined job. RoboCop rejects incomplete or duplicate alert groups before updating tickets.

### Changed

- PR reviews, consultations and both triage tasks run through two compiled gh-aw workflows. The three reviewers keep separate GitHub App identities and share target verification and publication. Infrastructure owns CI validation and required checks.
- Each PR head allows three rounds, ten questions, ten answers and six specialist runs across the reviewers. [Operator setup](docs/MAINTENANCE.md#codex-review-operations) covers existing persona API keys, discussion limits and OIDC grants.

### Removed

- Removed support for review markers without a run attempt and saved triage plans without an owner. Clerk Kent reads the current plan from the feedback issue body.
- Retired the direct inference clients and separate PR context and prior-review actions.

## 2026-12-18

### Fixed

- Obi-Wan now sees the vulnerability and malware results when a Dependabot PR changes a manifest or other source file.

## 2026-12-16

### Fixed

- Obi-Wan can now review verified Dependabot updates to the frontend npm lockfile even when the source diff is empty.

### Changed

- PR reviewers now check out the exact Agent Hub commit selected by GitHub without fetching the full history. Callers continue to use `@main`.

## 2026-12-15

### Added

- Use [preview-ui-states](.agents/skills/preview-ui-states/SKILL.md) to compare desktop and phone screenshots of app screens, including loading, error and confirmation states.

## 2026-12-14

### Added

- The [agent roster](docs/AGENT_ROSTER.md) now links to a guide for each agent and the [shared code](agents/shared/README.md). Each guide points to the relevant implementation and tests.

### Fixed

- Clerk Kent now requests Backlog when assigning a new Backlog issue so the board skips the brief move to Todo. RoboCop does the same when retrying a missing assignment on a new alert.

### Changed

- Clerk Kent now triages ordinary GitHub issues without posting progress or completion comments. Automatic retries reuse the same plan within the run.
- [Three repository switches](docs/SETUP.md#agent-switches) control PR review publishing, Clerk Kent issue triage and RoboCop alert triage independently.
- Clerk Kent and RoboCop now share [issue updates and verification](agents/shared/triage/scripts/). RoboCop checks for existing links before connecting alerts across feeds, to CodeQL tracking issues or to replacement tickets on a rerun.
- All three reviewers share actions to select the trusted commit and assemble review inputs. Issue intake now uses Octokit for GitHub App authentication. Only the triage step installs the locked dependencies.
- Agent directories now use lowercase, hyphenated names. Each agent script, GitHub script, action and workflow has a matching test file. [Test layout](docs/ARCHITECTURE.md#workflow-scripts-and-tests)
- [Contributor guidance](AGENTS.md#simplify-the-change) now calls for updating callers together and letting outdated callers fail clearly.

### Removed

- Removed the standalone review revision script. If an older run fails because it still calls that script, start a fresh review with the updated workflow.

## 2026-12-13

### Fixed

- Clerk Kent now finds existing sister links and dependencies beyond the first 100 results. RoboCop rechecks a newly assigned ticket before restoring Backlog so a later owner edit takes precedence.
- RoboCop includes Agent Hub’s `agents/` files in its security review alongside the GitHub Actions files.
- Reviewers now agree on line numbers for inline findings and thread resolution, including lines starting with `++` and patches without a final newline.

### Changed

- Each reviewer now owns its evidence rules and incomplete-review message. The workflow selects the reviewer, handles credentials and publishes the result. Clerk Kent checks new issues before the workflow supplies the model key.
- Clerk Kent and the reviewers use the same checks for protected labels and read model text only from OpenAI message items.
- Each review or triage task has `prompts/` for Markdown and `scripts/` for JavaScript. The three reviewers share the same thread instructions. Obi-Wan and RoboCop also share gateway instructions.
- Find common code in [shared/core/scripts/](agents/shared/core/scripts/), [shared/review/scripts/](agents/shared/review/scripts/) and [shared/triage/scripts/](agents/shared/triage/scripts/). Shared review instructions live in [review/prompts/](agents/shared/review/prompts/). GitHub Actions still controls scheduling, credentials and publication. [Where to make changes](docs/ARCHITECTURE.md)

## 2026-12-12

### Added

- [Clerk Kent intake](docs/SETUP.md#github-issue-intake) can now fill missing fields and connect related work on new GitHub issues across all six JudeVerse repositories, including issues created by integrations. Clerk Kent can link RoboCop tickets while leaving their fields to RoboCop. Each repository tracks triage separately within its existing OpenAI reviewer project.

### Changed

- Each [agent](docs/AGENT_ROSTER.md) now has a folder under `agents/` for its code and tests. Run `npm test --prefix .github` on Node.js 24 to check all four agents and shared actions.

### Removed

- Clerk Kent no longer requires Python, uv or a separate dependency installation in the issue workflow.

## 2026-12-10

### Added

- RoboCop links open JudeVerse tickets for the same verified security fix under **Related to**. Rerunning a feed picks up later tickets and repairs missing links. [Matching and recovery](docs/MAINTENANCE.md#alert-tickets-and-recovery)

### Fixed

- RoboCop checks the latest full CodeQL scan before treating a PR workflow’s missing `on.push` warning as informational. Missing, stale or mismatched coverage blocks approval. [CodeQL evidence](docs/MAINTENANCE.md#codeql-evidence)

## 2026-12-09

### Changed

- The JudeVerse issue skills and Clerk Kent setup guide include Mera Mera no Mi Chest in cross-repository work.

## 2026-12-06

### Changed

- The [Clerk Kent setup guide](docs/SETUP.md#clerk-kent-feedback) covers parent creation permissions, adoption checks and how to handle duplicate parents during daily triage.

## 2026-12-05

### Added

- The [agent roster](docs/AGENT_ROSTER.md) now lists Clerk Kent. The [feedback setup guide](docs/SETUP.md#clerk-kent-feedback) covers GitHub permissions and the credentials each app needs for posting and triage.

### Changed

- The shared review action applies model, reasoning effort, and output-token defaults for all three PR reviewers and alert triage. Each repository can still supply its own overrides.
- The [contributor guide](AGENTS.md#commit-attribution) and JudeVerse issue work and merge skills verify the active agent is OpenAI Codex before crediting it for changes it helped make.

## 2026-12-04

### Added

- New and reopened issues enter the JudeVerse project through Infrastructure’s reusable Triage Project workflow. [Project intake setup](https://github.com/VanillaIceCube/infrastructure/blob/main/docs/SETUP.md#judeverse-project-intake)
- Contributors can [manage individual JudeVerse tickets or audit the shared board](.agents/skills/README.md) using the repository's issue skills.
- Contributors can [implement tickets in a numbered workspace and review cross-repo adoption](.agents/skills/README.md#issue-implementation) as separate steps. The implementation skill names the chat with the ticket, workspace, and a short description.
- Contributors can [coordinate review waves through merge and promote verified work to production](.agents/skills/README.md#merge-and-deployment). Invoking the merge skill commits pending ticket changes across affected repos before pushing the review wave. Tickets enter In progress when implementation starts and In review when the local changes are ready to inspect.
- The [frontend skills](.agents/skills/README.md#frontend) support interactive design mockups and side-by-side desktop and phone previews of a running app.

## 2026-12-02

### Fixed

- All three PR reviewers now verify that their implementation commit belongs to AgentHub’s `main` history before accessing reviewer credentials.

## 2026-11-29

### Added

- Document when to use Context7 and how to set up Playwright MCP for local browser checks. [Contributor guide](AGENTS.md) · [Playwright MCP setup](docs/SETUP.md#playwright-mcp)

## 2026-11-28

### Added

- Run all three shared AI reviewers on eligible AgentHub PRs, with verdicts previewed in the run summary by default. [Pull request workflow](docs/WORKFLOWS.md#on-pull-requests)
- Add an [agent roster](docs/AGENT_ROSTER.md) covering pull request reviews and RoboCop’s security tickets.
- Map repository file placement and document contributor agreements for readable code, focused documentation, ownership and parity across JudeVerse. [Architecture](docs/ARCHITECTURE.md) · [Contributor guide](AGENTS.md)
- Document issue fields, relationships and status changes around a plain description. [Ticket structure](docs/TICKETS.md)
- Diagram GitHub pipelines by trigger and document automation upkeep. [Workflows](docs/WORKFLOWS.md) · [Maintenance](docs/MAINTENANCE.md)
- Document setup for local contributors and repositories that call AgentHub. [Setup](docs/SETUP.md)

### Fixed

- Provide RoboCop with per-PR malware results for dependency changes and mark verified zero-package scans out of scope.
- Allow RoboCop to approve otherwise eligible PRs when a skipped CodeQL language is verified absent from both the PR base and head.
- Keep pull request source out of the runner’s working tree while retaining diffs and file evidence for all three reviewers.
- Allow a GitHub Actions rerun to publish a revised review on the same pull request head.

### Changed

- Start new RoboCop security alert tickets in Backlog.
- Include all three AI reviewer results in `Required CI` for same-repository pull requests. [Pull request workflow](docs/WORKFLOWS.md#on-pull-requests)
- Use ⚔️ for Obi-Wan Code-nobi and 🤖 for RoboCop in pull request review headings.
- Document alert matching and recovery beside the owning action. Keep local test commands in setup and guidance on choosing a suite in maintenance.
- Run shared Infrastructure workflows from `main` and document this convention for security reviews.
- Align the root and contributor guides with JudeVerse and collect reviewer preview and publication instructions in [Maintenance](docs/MAINTENANCE.md#-reviewers-and-alert-triage).

## 2026-11-27

### Added

- Introduce reusable pull request reviewers for code, build results, and security findings.
- Add security alert triage that reconciles findings with GitHub issues and supports preview runs.
- Configure independent CI checks, scheduled alert workflows, and Dependabot policy for AgentHub.
