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
- **AgentHub's own alerts.** Configure `ROBOCOP_APP_ID` and `OPENAI_REVIEWERS_PROJECT_ID` as repository variables. The alert callers supply the `ROBOCOP_PRIVATE_KEY` and `ROBOCOP_OPENAI_API_KEY` secrets to triage issues here. [Alert caller](../.github/workflows/alert-vulnerability.yml) · [Triage workflow](../.github/workflows/triage-security.yml)
- **RoboCop sister links.** Give the RoboCop installation access to all [six JudeVerse repositories](../agents/shared/core/scripts/judeverse.js). After local publication, a read token covers Issues and either Dependabot alerts or Code scanning alerts and Contents. A separate Issues write token covers only repositories with missing links. Previews and empty feeds skip both tokens. [Matching and recovery](MAINTENANCE.md#alert-tickets-and-recovery)
- **Connecting a caller.** The calling repo supplies the selected workflow's named inputs and credentials. Preview a review on the same PR head before enabling publication in that caller. [Workflow interfaces](MAINTENANCE.md#-reviewers-and-alert-triage) · [Preview and cutover](MAINTENANCE.md#-preview-and-cutover)

### Codex reviews

Each caller passes the reviewer’s existing named key and GitHub App private key. Use `OBI_WAN_OPENAI_API_KEY`, `LINT_EASTWOOD_OPENAI_API_KEY` and `ROBOCOP_OPENAI_API_KEY` for their respective roles. The [three workflows](WORKFLOWS.md#codex-reviews) share the pinned Codex Action, model, effort and tool configuration. The Responses API token setting applies to alert grouping only.

Grant the investigation job read access to Actions, checks, contents and pull requests in the caller. Only RoboCop needs security events. GitHub’s built-in token reads the caller’s evidence during preparation. Public Git fetches provide sibling snapshots. Unavailable administrative data stays unknown. Enable reviews only where filtered data and run summaries can be public.

The [collector](../.github/scripts/review-evidence.js) limits each job to 80 file requests and 64 MiB of successful downloads. Job logs have a 4 MiB download limit and retain the final 96,000 characters after filtering. An archive can be up to 16 MiB, with up to 256 entries, 2 MiB per member and 8 MiB of expanded content. No archive paths are extracted. Previously generated review material, private keys and unsupported file formats are withheld. Automated filtering cannot guarantee that arbitrary test output is safe to disclose.

Leave `REVIEW_DIAGNOSTICS` unset unless an operator separately approves public-safe production observations. This optional Actions variable accepts a JSON array of up to 30 records. Bind each to the exact `service` (owner/repository), `head`, `environment` (`production`), `operation`, UTC `observedAt` and `expires`, `windowMinutes` (1–60) and allowlisted `values`. Records expire within an hour. Only aggregate container, ingress, storage, mail, OAuth, MCP and cost facts are accepted. Reviewers have no live infrastructure or production database credentials.

The optional [sandbox](../.github/scripts/review-sandbox.js) builds a local image using trusted tools and the base revision’s dependency manifests. Only the offline containers see the PR source as a worktree. They use unprivileged users, temporary storage, no external network, no host Docker socket and no live credentials. The browser and test processes have separate filesystems. Dependencies introduced by the PR may be unavailable. Test profiles use disposable data and app test suites. Neither the browser nor the SQL tool connects to production.

The sandbox also decodes up to six small PNG, JPEG, MP4 or WebM files per archive and twelve total. The decoder has no host mounts and returns a single image or a strip of video frames. Missing previews indicate a limit or decode failure. Text filtering cannot redact pixels. Enable only for public-safe test data.

For the MCP contract tests, run `npm ci --ignore-scripts --no-audit --no-fund` and `node --test server.test.js` under [the sandbox directory](../agents/shared/review/sandbox/). These verify tool discovery and input handling. Use a same-repository PR with publishing disabled with the sandbox enabled to verify application behavior.

### Agent switches

Set these repository variables in **Settings → Secrets and variables → Actions → Variables**. The shared workflows use the calling repository’s values. Set a switch to `true` to enable it. An unset or `false` switch has the effects below.

| Variable | When off |
| --- | --- |
| `AGENT_HUB_REVIEW_SANDBOX_ENABLED` | Tests, scratch SQLite, browser sessions and media decoding stay off. Enabling this switch applies only to PRs into `main`. |
| `AGENT_HUB_REVIEW_PUBLISHING_ENABLED` | PR reviews run in preview and can incur model charges. Reviewers do not post verdicts. |
| `AGENT_HUB_ISSUE_TRIAGE_ENABLED` | Clerk Kent skips automatic and manual triage, including model calls. Board intake and public issue submission continue. |
| `AGENT_HUB_SECURITY_TRIAGE_ENABLED` | RoboCop skips alert grouping and ticket updates for all three feeds. Security scans and PR reviews continue. |

## Clerk Kent issue intake

Django publishes app and MCP feedback as `clerk-kent-bookkeeper[bot]` and returns the original GitHub URL. The [issue intake workflow](../.github/workflows/triage-issues.yml) runs in the source repository using Agent Hub’s shared code. GitHub supplies the repository identity. It reads the public issue from GitHub and checks the author, state and routing labels.

### GitHub issue intake

1. Check that Infrastructure’s [validator on `main`](https://github.com/VanillaIceCube/infrastructure/blob/main/.github/scripts/validate-workflows.js) accepts the [test layout](ARCHITECTURE.md#workflow-scripts-and-tests). Publish this reusable workflow before [Infrastructure’s caller](https://github.com/VanillaIceCube/infrastructure/blob/main/.github/workflows/triage-project.yml), then connect the per-repo callers. Install Clerk Kent with Issues read/write and Metadata read in the six public [repositories](../agents/shared/core/scripts/judeverse.js). Search uses a read token. Writes are scoped to the issue repository or the pair being linked.
2. In each repository, set the Actions variable `CLERK_KENT_APP_ID=6069569` and the multiline PEM secret `CLERK_KENT_PRIVATE_KEY`. Keep `JUDEVERSE_PROJECT_TOKEN` for the board. Set `CLERK_KENT_MODEL` only to override the [default](../agents/clerk-kent/triage/scripts/classify-issue.js).
3. Create a separate restricted Responses API key named **Clerk Kent** in each repo’s existing OpenAI reviewer project. Store it as the repository Actions secret `CLERK_KENT_OPENAI_API_KEY`. Confirm `OPENAI_REVIEWERS_PROJECT_ID` matches that project. The originating repository pays for the full run, including cross-repo comparisons. Check project spending and filter [API usage](https://platform.openai.com/usage) by the dedicated key to distinguish Clerk Kent from code, build and security reviews.
4. Once the credentials are ready and any previous Django feedback worker is retired, set `AGENT_HUB_ISSUE_TRIAGE_ENABLED=true` in that repository.
5. Open a ticket and follow **Triage Project** and its **Clerk Kent issue intake** job in the source repository. Verify the card and lane, missing Type, Priority, Domain, Size and assignment. Replay the same issue and confirm that existing choices, links and original text survive. Verify that RoboCop reports and newly generated parents skip the model step. Check both the native and board status on a generated parent. RoboCop handles its own metadata and remains eligible for relationships.

### Recovery and integrations

GitHub [suppresses the issue workflow](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow) for issues opened using a workflow’s default `GITHUB_TOKEN`. Use a GitHub App token to create the issue or send the same dispatch explicitly after publication. For a missed event or a failed run, check that [issue triage is enabled](#agent-switches), then use **Actions → Triage Project → Run workflow** on `main` in the original repository with only the issue number. A credential with the dispatch permission can also run the following command.

```sh
gh workflow run triage-project.yml --repo VanillaIceCube/notoli --ref main -f number=123
```

The job retries after 15 and 60 seconds. For ordinary issues, automatic retries reuse the plan in memory. A manual run classifies again and checks existing fields and links before writing. Verified branch URLs appear in the run log. Clerk Kent leaves the description and discussion alone. App and MCP feedback carries a hidden marker and the saved decision in the GitHub issue body. Retrying reconciles missing writes. Generated parents are marked separately and never initiate another classification. Simultaneous reports in separate issues can still race when creating a shared parent. Check for duplicates during daily triage.

### App repository settings

Enable posting in Actions with `DJANGO_PUBLIC_FEEDBACK_ENABLED=true`, `CLERK_KENT_APP_ID`, and `CLERK_KENT_PRIVATE_KEY`. Create the `user-feedback` label first. Django returns the link directly. Submitting the same report again creates another issue.

For cutover, [retire the old feedback service](https://github.com/VanillaIceCube/infrastructure/blob/main/deploy/README.md#retire-the-feedback-service) and record any unfinished issue numbers. Coordinate each app release with its caller update to avoid running both classifiers. Retry any issues opened during the switch by number. Once verified, remove the obsolete deployment settings `FEEDBACK_TRIAGE_ENABLED`, `FEEDBACK_TRIAGE_MODEL` and `FEEDBACK_SEARCH_REPOS`. Keep the GitHub App credentials in the app for posting. Store the Clerk Kent model key only in Actions.

Verify product and shared reports from the app and MCP. Confirm the returned URLs still resolve, the original submission is preserved, matching reports share one eligible parent and reciprocal peer links, and new parents have Backlog on both the issue and its project card.
