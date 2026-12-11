# Changelog

All notable changes to this project are documented in this file.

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
