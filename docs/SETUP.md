# 🧰 AgentHub setup

<a id="agenthub-setup"></a>

## 💻 Local development

Use Node.js 24. From the repository root, install the locked test dependencies.

```sh
npm ci --prefix .github --ignore-scripts --no-audit --no-fund
```

## 🧪 Verify locally

Run `npm test --prefix .github` to test all four agents and their shared actions. The tests simulate GitHub and OpenAI. [Test coverage and fixtures](MAINTENANCE.md#-local-checks)

### Playwright MCP

Set up Playwright MCP once on the machine that runs Codex. You need Node.js 20 or later, npm, and a supported browser. Codex launches the server with an isolated browser profile. [Playwright MCP setup](https://github.com/microsoft/playwright-mcp#codex)

On Windows, run this in PowerShell with the Codex desktop CLI available. It uses the active Node installation and keeps generated browser artifacts in the temporary directory.

```powershell
$node = (Get-Command node.exe -CommandType Application).Source
$npx = Join-Path (Split-Path -Parent $node) 'node_modules/npm/bin/npx-cli.js'
$outputDir = Join-Path $env:TEMP 'codex-playwright-mcp'
codex.exe mcp add playwright -- $node $npx -y '@playwright/mcp@0.0.86' --isolated --output-dir $outputDir
```

On macOS or Linux, use the `codex` and `npx` commands on your `PATH`.

```sh
codex mcp add playwright -- npx -y '@playwright/mcp@0.0.86' --isolated --output-dir "${TMPDIR:-/tmp}/codex-playwright-mcp"
```

Restart Codex and type `/mcp` to confirm `playwright` is connected. Start the affected consumer app using its own local development guide. Give Codex the app URL, the reviewer or change under investigation, and the browser behavior to verify. [Codex MCP setup](https://learn.chatgpt.com/docs/extend/mcp?surface=app#connect-codex-to-an-mcp-server)

> Use Playwright MCP to open the local consumer app at the URL I provide. Verify the browser behavior described in the ticket and report the steps and result.

<a id="repository-settings"></a>

## ⚙️ Repository settings

- **CI.** Pull requests to `main` run workflow linting, reviewer and triage tests, and shared security checks. The aggregate check is `Required CI`. Dependabot checks GitHub Actions and the npm packages under `.github/`. [Pipelines](WORKFLOWS.md) · [Dependabot configuration](../.github/dependabot.yml)
- **Branch protection.** Require the common, reviewer, and AgentHub check profiles from GitHub Actions on `main`. Preserve the existing PR-only bypass and verify the exact check names on fresh PRs before changing the ruleset. [Required check profiles](https://github.com/VanillaIceCube/infrastructure/blob/main/.github/config/required-checks.json) · [Rollout and verification](https://github.com/VanillaIceCube/infrastructure/blob/main/docs/MAINTENANCE.md#main-branch-required-checks)
- **AgentHub's own alerts.** Configure `ROBOCOP_APP_ID` and `REVIEW_GATEWAY_HOST` as repository variables. The alert callers supply the `ROBOCOP_PRIVATE_KEY` and `ROBOCOP_TRIAGE_KEY` secrets to triage issues here. [Alert caller](../.github/workflows/alert-vulnerability.yml) · [Triage workflow](../.github/workflows/triage-security.yml)
- **RoboCop sister links.** Give the RoboCop installation access to all [six JudeVerse repositories](../agents/shared/core/scripts/judeverse.js). After local publication, a read token covers Issues and either Dependabot alerts or Code scanning alerts and Contents. A separate Issues write token covers only repositories with missing links. Previews and empty feeds skip both tokens. [Matching and recovery](MAINTENANCE.md#alert-tickets-and-recovery)
- **Connecting a caller.** The calling repo supplies the selected workflow's named inputs and credentials. Preview a review on the same PR head before enabling publication in that caller. [Workflow interfaces](MAINTENANCE.md#-reviewers-and-alert-triage) · [Preview and cutover](MAINTENANCE.md#-preview-and-cutover)

Review the [Codex rollout prerequisites](MAINTENANCE.md#codex-review-operations) before configuring the gateway or changing a caller. These switches alone cannot authorize paid use.

### Agent switches

Set these repository variables in **Settings → Secrets and variables → Actions → Variables**. The shared workflows use the calling repository’s values. Set a switch to `true` to enable it. An unset or `false` switch has the effects below.

| Variable | When off |
| --- | --- |
| `CODEX_REVIEWS_ENABLED` | Stop before inference. A required review will fail until the operator restores service or rolls back. |
| `AGENT_HUB_REVIEW_PUBLISHING_ENABLED` | Automatic reviews can still incur charges. Only the run summary receives the verdict. Manual modes check their own publication input. |
| `CODEX_COLLABORATION_ENABLED` | No specialist comments or consultation request. |
| `CODEX_REPLIES_ENABLED` | Manual replies stop before inference. |
| `CODEX_TRIAGE_ENABLED` | Stop both issue and alert processing before inference or reconciliation. Board intake continues. |
| `AGENT_HUB_ISSUE_TRIAGE_ENABLED` | Clerk Kent skips automatic and manual triage, including model calls. Board intake and public issue submission continue. |
| `AGENT_HUB_SECURITY_TRIAGE_ENABLED` | RoboCop skips alert grouping and ticket updates for all three feeds. Security scans and PR reviews continue. |

## Clerk Kent issue intake

Django publishes app and MCP feedback as `clerk-kent-bookkeeper[bot]` and returns the original GitHub URL. The [issue intake workflow](../.github/workflows/triage-issues.yml) runs in the source repository using Agent Hub’s shared code. GitHub supplies the repository identity. It reads the public issue from GitHub and checks the author, state and routing labels.

### GitHub issue intake

1. Check that Infrastructure’s [validator on `main`](https://github.com/VanillaIceCube/infrastructure/blob/main/.github/scripts/validate-workflows.js) accepts the [test layout](ARCHITECTURE.md#workflow-scripts-and-tests). Coordinate [Infrastructure’s caller](https://github.com/VanillaIceCube/infrastructure/blob/main/.github/workflows/triage-project.yml) and the repository callers in the [same rollout](https://github.com/VanillaIceCube/infrastructure/blob/main/docs/MAINTENANCE.md#coordinated-workflow-rollout). Install Clerk Kent with Issues read/write and Metadata read in the six public [repositories](../agents/shared/core/scripts/judeverse.js). Search uses a read token. Writes are scoped to the issue repository or the pair being linked.
2. In each repository, set the Actions variable `CLERK_KENT_APP_ID=6069569` and the multiline PEM secret `CLERK_KENT_PRIVATE_KEY`. Keep `JUDEVERSE_PROJECT_TOKEN` for the board.
3. Provide the dedicated `CLERK_KENT_TRIAGE_KEY` gateway credential and `REVIEW_GATEWAY_HOST`. The gateway holds the upstream key. Confirm that both the repository and the `issues` role are authorized for `triage` mode. [Operator requirements](MAINTENANCE.md#metering-and-shutdown)
4. Once the credentials are ready and any previous Django feedback worker is retired, set `CODEX_TRIAGE_ENABLED=true` and `AGENT_HUB_ISSUE_TRIAGE_ENABLED=true` in that repository.
5. Open a ticket and follow **Triage Project** and its **Clerk Kent issue intake** job in the source repository. Verify the card and lane, missing Type, Priority, Domain, Size and assignment. Replay the same issue and confirm that existing choices, links and original text survive. Verify that RoboCop reports and newly generated parents skip the model step. Check both the native and board status on a generated parent. RoboCop handles its own metadata and remains eligible for relationships.

### Recovery and integrations

gh-aw checks the triggering actor. Verify Clerk Kent and Dependabot bot admission and maintainer-triggered runs. Issues opened by users outside the permitted roles may require a maintainer to dispatch by number. [Trigger restrictions](https://github.github.com/gh-aw/reference/triggers/)

GitHub [suppresses the issue workflow](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow) for issues opened using a workflow’s default `GITHUB_TOKEN`. Use a GitHub App token to create the issue or send the same dispatch explicitly after publication. For a missed event or a failed run, check that [issue triage is enabled](#agent-switches), then use **Actions → Triage Project → Run workflow** on `main` in the original repository with only the issue number. A credential with the dispatch permission can also run the following command.

```sh
gh workflow run triage-project.yml --repo VanillaIceCube/notoli --ref main -f number=123
```

The publication step retries eligible GitHub failures after 15 and 60 seconds. For ordinary issues, automatic retries reuse the plan in memory. A manual run classifies again and checks existing fields and links before writing. Verified branch URLs appear in the run log. Clerk Kent leaves the description and discussion alone. App and MCP feedback carries a hidden marker and the saved decision in the GitHub issue body. Retrying reconciles missing writes. Generated parents are marked separately and never initiate another classification. Simultaneous reports in separate issues can still race when creating a shared parent. Check for duplicates during daily triage.

### App repository settings

Enable posting in Actions with `DJANGO_PUBLIC_FEEDBACK_ENABLED=true`, `CLERK_KENT_APP_ID`, and `CLERK_KENT_PRIVATE_KEY`. Create the `user-feedback` label first. Django returns the link directly. Submitting the same report again creates another issue.

For cutover, [retire the old feedback service](https://github.com/VanillaIceCube/infrastructure/blob/main/deploy/README.md#retire-the-feedback-service) and record any unfinished issue numbers. Coordinate each app release with its caller update to avoid running both classifiers. Retry any issues opened during the switch by number. Once verified, remove the obsolete deployment settings `FEEDBACK_TRIAGE_ENABLED`, `FEEDBACK_TRIAGE_MODEL` and `FEEDBACK_SEARCH_REPOS`. Keep the GitHub App credentials in the app for posting. Store the Clerk Kent upstream model key only on the gateway.

Verify product and shared reports from the app and MCP. Confirm the returned URLs still resolve, the original submission is preserved, matching reports share one eligible parent and reciprocal peer links, and new parents have Backlog on both the issue and its project card.
