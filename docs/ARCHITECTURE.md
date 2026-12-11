# 🏗️ AgentHub architecture

<a id="agenthub-architecture"></a>

AgentHub owns JudeVerse’s code, build and security reviewers and the workflow that reconciles alerts with GitHub issues. A change to what a reviewer asks, which evidence it reads or what it publishes belongs here. Infrastructure owns the scanners and deterministic CI gates. Each caller owns its triggers, credentials, issues and merge policy. [Workflow contracts](MAINTENANCE.md#-reviewers-and-alert-triage)

<a id="repository-root-and-github-configuration"></a>

## 📁 Repository root and GitHub configuration

| Location | What belongs here |
| --- | --- |
| Repository root | `README.md` introduces the project, `AGENTS.md` describes contributor responsibilities, `CHANGELOG.md` records changes for readers, and `LICENSE.md` holds the license. Put exclusion patterns for credential files and local dependencies in `.gitignore` and checkout conventions in `.gitattributes`. |
| [.agents/skills/](../.agents/skills/README.md) | Each shared JudeVerse skill has a `SKILL.md` entry point. Implementation and parity share a numbered workspace and use the frontend skills for mockups or live previews. The merge skill releases that workspace after PR review and a scoped ticket audit. The deployment skill follows each target's release workflow and closes tickets after live verification. The frontend skills keep reusable preview files in their own `assets/` folders. |
| [.github/](../.github/) | GitHub Actions workflows, reviewer actions, and CI scripts live here. `dependabot.yml` sets update ecosystems and schedules, and `package.json` with `package-lock.json` defines the Node 24 test environment and locked dependencies. |
| [docs/](./) | Record agent responsibilities in [AGENT_ROSTER.md](AGENT_ROSTER.md), configuration in [SETUP.md](SETUP.md), and issue tracking in [TICKETS.md](TICKETS.md). Put pipeline diagrams in [WORKFLOWS.md](WORKFLOWS.md) and automation upkeep in [MAINTENANCE.md](MAINTENANCE.md). |

Write standalone programs, action implementations and executable tests under `.github/` as JavaScript (`.js`). YAML declares workflows, composite action metadata, short runner commands and prompt text. JSON stores package metadata and fixture data. Use Markdown for the setup, workflow and action guides.

<a id="workflows-and-prompts"></a>

## 📝 Workflows and prompts

Put each GitHub Actions workflow directly in [.github/workflows/](../.github/workflows/) with a lowercase, hyphenated `.yml` name. Put the trigger or `workflow_call` contract, permissions, checkout, job conditions, token creation and action calls in that file.

| Change | Where to put it |
| --- | --- |
| Reviewer instructions, expected verdict or evidence wiring | Edit `system_prompt` and `prompt_prefix` in [review-code.yml](../.github/workflows/review-code.yml), [review-build.yml](../.github/workflows/review-build.yml), or [review-security.yml](../.github/workflows/review-security.yml). Pair changes to the output format with the publisher that reads it. |
| Alert triage contract or permissions | [triage-security.yml](../.github/workflows/triage-security.yml) accepts a feed and publication flag and mints RoboCop’s tokens. The **alert-grouping prompt** and expected group format live in the [track-security-alerts action manifest](../.github/actions/track-security-alerts/action.yml). |
| When AgentHub runs a feed or its own CI | `alert-codeql.yml`, `alert-malware.yml` and `alert-vulnerability.yml` supply this repo’s schedules and manual entry points. `ci-orchestrator.yml` runs this repo’s checks and collects their results. `ci-auto-merge.yml` calls Infrastructure’s Dependabot policy. Another repository changes its schedule or publication setting in its own caller. |

For a PR review, the workflow checks out `VanillaIceCube/agent-hub` at `refs/heads/main` at the workspace root. It verifies that `job.workflow_sha` is reachable from that checkout, then switches to the exact workflow commit. This lets queued jobs and reruns use their original reviewer code after `main` advances. It fetches the caller’s exact PR base and head into a bare Git repository at `subject/` with the read-only workflow token before creating reviewer App tokens. The reviewer reads the proposed source and discussion as data. Each persona has its own App identity, credentials, budget and historical review markers. The default preview writes a verdict to the run summary. When publication is enabled, a separate token writes the review after the publisher checks the current head. Alert triage uses a feed-scoped read token, matches tickets by source alert references and uses a separate issue-writing token for publication. Cross-repository calls to the shared workflows use `@main`, and third-party actions use reviewed commit SHAs. [Review and publication flow](MAINTENANCE.md#-reviewers-and-alert-triage)

<a id="reusable-actions"></a>

## 🧩 Reusable actions

Create a lowercase, hyphenated folder in [.github/actions/](../.github/actions/) for a reusable step. Declare inputs, outputs and composite steps in `action.yml`. Make the manifest invoke the adjacent `<directory-name>.js` using `GITHUB_ACTION_PATH` for a Node command or the checked-out action module for `actions/github-script`. Keep helpers used by one action beside its entry point. Call the action from its owning workflow or another reachable action.

| Action directory | Implementation responsibility |
| --- | --- |
| [.github/actions/get-pr-diff/](../.github/actions/get-pr-diff/) | Read the base and head in Git, number added lines and report whether the diff fits the review budget. Put changes to line numbering or diff limits here. |
| [.github/actions/get-prior-ai-reviews/](../.github/actions/get-prior-ai-reviews/) | Verify the bot identity and collect bounded discussion and previous feedback for that reviewer. |
| [.github/actions/request-ai-response/](../.github/actions/request-ai-response/) | Validate the model, effort and budget, read a permitted runner-temporary context file, call the Responses API and report usage. A new context filename must be accepted by this action as well as written by its caller. |
| [.github/actions/publish-ai-review/](../.github/actions/publish-ai-review/) | Parse and render the verdict and place inline comments in `publish-ai-review.js`. RoboCop approvals require the [CodeQL eligibility decision](MAINTENANCE.md#codeql-evidence) passed directly from the evidence collector. Change how the reviewer follows up or resolves its own threads in `reconcile-ai-review.js`. |
| [.github/actions/track-security-alerts/](../.github/actions/track-security-alerts/) | Read and normalize one feed in `track-security-alerts.js`. Change grouping instructions in `action.yml` and caller issue reconciliation in `sync-security-alerts.js`. After publication, `link-security-sisters.js` compares GitHub evidence across JudeVerse and verifies native peer links. [Matching and recovery](MAINTENANCE.md#alert-tickets-and-recovery) |

<a id="workflow-scripts-and-tests"></a>

## 🧪 Workflow scripts and tests

| Location | Where to make a change |
| --- | --- |
| [.github/scripts/](../.github/scripts/) | Put standalone workflow programs and shared modules directly here. Use lowercase, hyphenated `.js` filenames and start command names with a verb, as in `get-major-upgrade-evidence.js`. The three `write-*-review-context.js` scripts assemble each reviewer’s evidence. `get-security-evidence.js` gathers scan data and `evaluate-codeql-results.js` interprets CodeQL coverage. `comment-marker-prefix.js` is shared by review and ticket code. |
| [.github/tests/](../.github/tests/) | Use Node’s built-in test runner. Add `<source-name>.test.js` directly under `unit/` or `integration/`, using the stem of the script, action implementation or workflow under test. The npm command discovers both directories at that depth. |
| [.github/tests/unit/](../.github/tests/unit/) | Use isolated inputs to exercise a rule or module. CodeQL interpretation pairs with `evaluate-codeql-results.test.js`. Issue reconciliation rules pair with `sync-security-alerts.test.js`. |
| [.github/tests/integration/](../.github/tests/integration/) | Exercise a workflow or action across files, Git, runner inputs or a simulated API. `write-code-review-context.js` pairs with `write-code-review-context.test.js`. `publish-ai-review.test.js` checks verdicts and the three PR workflows’ publishing steps. `track-security-alerts.test.js` covers the three feeds and their shared action. |
| [.github/tests/fixtures/](../.github/tests/fixtures/) | Put reusable test data in lowercase, hyphenated files, such as `ai-review-bodies.json` for rendering reviews and `dependabot-grouped-updates.json` for major-upgrade evidence. Generated review contexts and live alert lists belong under `RUNNER_TEMP` during a run. |

For example, adding evidence to RoboCop’s PR review can touch the security evidence collector, `write-security-review-context.js`, and the prompt in `review-security.yml`. Extend the integration suites for the pieces that change. For a change to how RoboCop closes an alert ticket, start with `sync-security-alerts.js` and its unit suite.

From the repository root, install the locked dependencies with `npm ci --prefix .github --ignore-scripts --no-audit --no-fund` and run `npm test --prefix .github` on Node 24. The PR workflow also lints and audits workflow definitions with Infrastructure’s shared tools. [CI entry point](../.github/workflows/ci-orchestrator.yml)
