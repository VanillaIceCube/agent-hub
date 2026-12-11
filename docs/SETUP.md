# 🧰 AgentHub setup

<a id="agenthub-setup"></a>

## 💻 Local development

Use Node.js 24. From the repository root, install the locked dependencies for the reviewer and alert actions.

```sh
npm ci --prefix .github --ignore-scripts --no-audit --no-fund
```

## 🧪 Verify locally

Run `npm test --prefix .github` from the repository root to run both suites. [Test coverage and fixtures](MAINTENANCE.md#-local-checks)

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

## ⚙️ Repository settings

- **CI.** Pull requests to `main` run workflow linting, reviewer and triage tests, and shared security checks. The aggregate check is `Required CI`. Dependabot checks GitHub Actions and the npm packages under `.github/`. [Pipelines](WORKFLOWS.md) · [Dependabot configuration](../.github/dependabot.yml)
- **Branch protection.** Require the common, reviewer, and AgentHub check profiles from GitHub Actions on `main`. Preserve the existing PR-only bypass and verify the exact check names on fresh PRs before changing the ruleset. [Required check profiles](https://github.com/VanillaIceCube/infrastructure/blob/main/.github/config/required-checks.json) · [Rollout and verification](https://github.com/VanillaIceCube/infrastructure/blob/main/docs/MAINTENANCE.md#main-branch-required-checks)
- **AgentHub's own alerts.** Configure `ROBOCOP_APP_ID` and `OPENAI_REVIEWERS_PROJECT_ID` as repository variables. The alert callers supply the `ROBOCOP_PRIVATE_KEY` and `ROBOCOP_OPENAI_API_KEY` secrets to triage issues here. [Alert caller](../.github/workflows/alert-vulnerability.yml) · [Triage workflow](../.github/workflows/triage-security.yml)
- **RoboCop sister links.** Give the RoboCop installation access to all [six JudeVerse repositories](../.github/actions/track-security-alerts/link-security-sisters.js). After local publication, a read token covers Issues and either Dependabot alerts or Code scanning alerts and Contents. A separate Issues write token covers only repositories with missing links. Previews and empty feeds skip both tokens. [Matching and recovery](MAINTENANCE.md#alert-tickets-and-recovery)
- **Connecting a caller.** The calling repo supplies the selected workflow's named inputs and credentials. Preview a review on the same PR head before enabling publication in that caller. [Workflow interfaces](MAINTENANCE.md#-reviewers-and-alert-triage) · [Preview and cutover](MAINTENANCE.md#-preview-and-cutover)

## Clerk Kent feedback

Each app’s Django backend posts feedback as `clerk-kent-bookkeeper[bot]` and returns the public issue URL immediately. The app’s Django worker then triages the report. Configure Clerk Kent in each app repository that accepts public feedback.

### GitHub access

The `clerk-kent-bookkeeper` GitHub App is installed on **All repositories** with **Issues** read and write and **Metadata** read. The backend limits each installation token to the operation it performs.

- **Publishing** uses an Issues write token for the submitting app’s public repository. Create the `user-feedback` label there before enabling submissions.
- **Search** uses a read-only token for Notoli, MacroMapper, Mera Mera no Mi Chest, FullStack Template, Infrastructure and Agent Hub. Only eligible open issues qualify as parents.
- **Triage** uses a write token for each issue’s repository or the two repositories involved in a native link. Clerk Kent verifies peer, dependency and Development links. [Feedback triage](https://github.com/VanillaIceCube/fullstack-template/blob/main/docs/FEEDBACK.md#automatic-triage)
- **Parent creation** requires Issues write access in the owning repository. Clerk Kent checks recent issues before posting. If two apps create parents at the same time, consolidate them during daily triage.

[Infrastructure’s project intake workflow](https://github.com/VanillaIceCube/infrastructure/blob/main/docs/SETUP.md#judeverse-project-intake) adds issues to the JudeVerse board and verifies Backlog for new Clerk Kent parents with `JUDEVERSE_PROJECT_TOKEN`.

### App repository settings

Set these under **Settings → Secrets and variables → Actions** in the app repository. Both switches default to off.

| Feature | Variables | Secrets |
| --- | --- | --- |
| Public posting | `DJANGO_FEEDBACK_PUBLIC_ENABLED=1`, `CLERK_KENT_APP_ID=6069569` | `CLERK_KENT_PRIVATE_KEY` containing the multiline PEM |
| Background triage | `FEEDBACK_TRIAGE_ENABLED=1`, same app ID | Same private key and a separate `CLERK_KENT_OPENAI_API_KEY` for each app |

When onboarding an application, check that a product-only report keeps its original issue and receives all four planning fields. Submit shared feedback from one app, wait for triage to finish, then submit matching feedback from a sister app. Verify a single eligible parent in the owning repo, the original report URLs, native sub-issues and peer links in both directions, and Backlog on a newly created parent and its project item. If triage stalls, [check the worker and retry the existing issue](https://github.com/VanillaIceCube/fullstack-template/blob/main/docs/FEEDBACK.md#run-and-recover-the-worker). To pause new submissions while the worker drains the queue, disable public posting, leave triage enabled and redeploy.
