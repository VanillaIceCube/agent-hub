# Changelog

All notable changes to this project are documented in this file.

## 2026-12-30

### Changed

- Clerk Kent skips changelog requests for routine Dependabot updates. Missing entries and minor corrections are optional on every PR. Only demonstrably dangerous changelog instructions can block a merge.

## 2026-12-27

### Fixed

- RoboCop distinguishes package checks from image scanning on Docker digest updates. Incomplete review checks name the affected areas when available and point to the job summary.

### Changed

- The [deployment skill](.agents/skills/deploy-judeverse-issues/SKILL.md#inspect-the-shared-production-host) directs operators to the DigitalOcean Docker Agent first and documents the approved desktop SSH fallback and when to pause promotion.

## 2026-12-24

### Added

- Clerk Kent reviews issue progress, PR details, documentation and changelogs. A failed update blocks CI while the review still reports verified changes and unresolved findings.
- Obi-Wan now assesses six engineering areas. Lint Eastwood reports Build separately from Tests, and RoboCop distinguishes vulnerability and malware results from three security assessments.

### Fixed

- RoboCop now checks the last full CodeQL scan after a manual alert triage run, so a triage-only run no longer hides valid scan results.
- Reviewers can now see the GitHub issue type separately from custom fields, so Clerk Kent can tell when a linked issue is already classified.

### Changed

- Issue and security alert triage now share the `AGENT_HUB_TRIAGE_*` switch, model and reasoning effort. PR review settings and API keys stay separate.
- The [setup guide](docs/SETUP.md) lists the GitHub App permissions and credentials Clerk Kent needs to publish reviews on regular and Dependabot PRs.
- Operators can track OpenAI usage separately for PR reviews, issue triage and security triage. Configure `CLERK_KENT_REVIEW_OPENAI_API_KEY` for reviews and `ROBOCOP_TRIAGE_OPENAI_API_KEY` for alerts.

## 2026-12-23

### Fixed

- Clerk Kent stops after a failed classification and preserves the session limit. RoboCop reports session failures during alert grouping before ticket reconciliation starts.
- Agents can continue when OpenCode reports a failed shell command in separate text parts.
- PR reviews stop if OpenCode loses or changes an evidence page. Review logs identify the failure and retain available token counts even when the model stops early.

### Changed

- Clerk Kent and RoboCop now inspect the caller’s code in offline OpenCode sessions for issue and security triage. Clerk Kent’s per-turn output allowance rises from 900 to 4,096 tokens. Both tasks report session usage. The elapsed time field is now `session_duration_ms` (formerly `request_latency_ms`).
- Obi-Wan, Lint Eastwood and RoboCop now use OpenCode to investigate pull requests. Each can edit a disposable copy and run targeted tests offline. The existing CI checks, review settings and GitHub App identities still apply.
- AgentHub CI tests the pinned OpenCode release with simulated model replies.

## 2026-12-22

### Added

- All three PR reviewers can inspect Git history, filtered CI evidence and public documentation through the same read-only Agents SDK tools.

### Fixed

- Reviewers use their own prerequisite checks while Required CI waits for their verdicts.
- Reviewers can see literal workflow token permissions and checkout credential settings while sensitive values remain filtered.
- Approvals and passing comments require every page of the patch. The Actions summary shows the proposed verdict, blocking checks and publication status.
- Reviewers can read artifact guides such as `credentials-guide.md` without exposing key files or files inside credential directories.

### Changed

- Reviewers have up to 48 turns within the same 20 minutes. Investigation logs include usage and patch coverage even when a reviewer reaches the limit.
- PR reviews show each reviewer’s three checks and verdict. Suggestions and blockers on changed lines include a table explaining why they matter and what to do. General advice stays below the scorecard.
- PR reviews, issue triage and security triage have separate on/off, model and reasoning settings. All default to medium effort. Disabled reviewers skip model calls. Enabled reviewers publish directly.
- Output limits are fixed in code. Reviewers no longer ingest operator-supplied production observations.
- Reviewers can research any public site or topic and query Context7 by library name or known ID. Hosted search runs separately from the review conversation.
- Find agent capabilities in `agents/shared/core/tools/` and run `npm ci --ignore-scripts` and `npm test` from the repository root.
- Obi-Wan, Lint Eastwood and RoboCop now use the Responses API through the OpenAI Agents SDK. Each keeps its own key, instructions and publishing identity.
- Dependabot Policy now listens for the renamed CI orchestrator. The previous CI title is retired.
- The separate lint and test gates replace the combined Workflow lint check.

## 2026-12-21

### Fixed

- Missing CI step details no longer hide other jobs from reviewers. Invalid optional production observations produce a warning and leave the review running.
- Alert grouping now includes the initial repository lookup request in token totals and estimated cost.

### Changed

- Reviewers can pass their check with a non-blocking suggestion in the PR review summary. Dependabot auto-merge still requires three explicit approvals on the current revision.
- RoboCop now requires a successful malware scan on Infrastructure PRs, matching the other five repositories.
- Agent Hub now runs workflow lint and the full Node.js suite as independent Infrastructure gates. Reviewers receive both results even when one gate fails.
- All three PR reviewers now wait for the same checks and can inspect the same filtered reports, alerts, major releases and auto-merge evidence. Issue and alert triage can request [repository evidence](docs/WORKFLOWS.md#shared-reads-and-separate-decisions) with the same read permissions. Publication stays separate.
- Find alert grouping in [group-security-alerts](.github/actions/group-security-alerts/), evidence readers in [run-ai-review](.github/actions/run-ai-review/) and [verdict validation](agents/shared/review/scripts/validate-verdict.js) in shared review code.
- Find the Codex tool settings and verdict schema in [review/config/](agents/shared/review/config/). Shared instructions remain in [review/prompts/](agents/shared/review/prompts/).
- Each agent now keeps its identity in one `system.md`. RoboCop uses the same voice in PR reviews and alert summaries while keeping ticket titles and recommendations practical.
- Group workflow names by responsibility in Actions. CI and scheduled CodeQL scans now use Infrastructure’s `gate-codeql.yml`.
- Clerk Kent’s issue workflow adds opened and reopened issues to JudeVerse even when AI triage is off. Use `triage-issues.yml` for manual retries.
- GitHub Actions now shows the agent’s name alongside each of the three review tasks and two triage tasks.
- CI runs three independent Codex reviews. Each reviewer inspects JudeVerse source, CI results and verified text artifacts without executing PR code. Screenshots and videos appear in the artifact inventory only. A separate job verifies the verdict and publishes only when enabled. Reviews skip PR discussions and leave existing threads alone.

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
