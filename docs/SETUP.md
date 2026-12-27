# 🧰 AgentHub setup

<a id="agenthub-setup"></a>

## 💻 Local development

Use Node.js 24. From the repository root, install the locked test dependencies.

```sh
npm ci --ignore-scripts --no-audit --no-fund
```

## 🧪 Verify locally

Run `npm test` to test all four agents and their shared actions. The tests simulate GitHub and OpenAI. [Test coverage and fixtures](MAINTENANCE.md#-local-checks)

AgentHub CI runs a real offline OpenCode session with simulated model replies. It uses the [same verified release](../agents/shared/core/scripts/opencode-container.js) as the reviewers and needs no API key. To include this test locally on x64, start Docker with Linux containers, set `OPENCODE_TEST_BINARY` to the absolute path of the extracted Linux x64 binary and run `npm test`.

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

- **CI.** Pull requests to `main` call Infrastructure’s shared lint, test and security gates. The independent `Lints / Agent Hub lint` and `Tests / Agent Hub tests` checks cover workflow validation and the full Node.js suite. The aggregate check is `Required CI`. Dependabot checks GitHub Actions and the npm packages under `.github/`. [Pipelines](WORKFLOWS.md) · [Dependabot configuration](../.github/dependabot.yml)
- **Branch protection.** Require the common, reviewer, and AgentHub check profiles from GitHub Actions on `main`. Preserve the existing PR-only bypass and verify the exact check names on fresh PRs before changing the ruleset. [Required check profiles](https://github.com/VanillaIceCube/infrastructure/blob/main/.github/config/required-checks.json) · [Rollout and verification](https://github.com/VanillaIceCube/infrastructure/blob/main/docs/MAINTENANCE.md#main-branch-required-checks)
- **AgentHub's own alerts.** Configure `ROBOCOP_APP_ID` and `OPENAI_REVIEWERS_PROJECT_ID` as repository variables. The alert callers supply the `ROBOCOP_PRIVATE_KEY` and `ROBOCOP_TRIAGE_OPENAI_API_KEY` secrets to triage issues here. [Alert caller](../.github/workflows/alert-vulnerability.yml) · [Triage workflow](../.github/workflows/triage-security.yml)
- **RoboCop sister links.** Give the RoboCop installation access to all [six JudeVerse repositories](../agents/shared/core/scripts/judeverse.js). After local publication, a read token covers Issues and either Dependabot alerts or Code scanning alerts and Contents. A separate Issues write token covers only repositories with missing links. Previews and empty feeds skip both tokens. [Matching and recovery](MAINTENANCE.md#alert-tickets-and-recovery)
- **Connecting a caller.** The calling repo supplies the selected workflow's named inputs and credentials. [Workflow interfaces](MAINTENANCE.md#-reviewers-and-alert-triage) and [rollout checks](MAINTENANCE.md#reviewer-rollout)

### AI reviews

The [four workflows](WORKFLOWS.md#ai-reviews) use the [same model and tools](../agents/shared/review/scripts/investigate.js). Each key needs access to the selected model through the Responses API. The runner reads no interactive session or Codex configuration. Both triage tasks share the same pinned OpenCode installation, offline isolation and model settings.

For bookkeeping, reuse Clerk Kent’s `CLERK_KENT_APP_ID` and `CLERK_KENT_PRIVATE_KEY`. Grant Contents read, Pull requests write and Issues write on the installation. Store all four App keys and the four review model keys in both Actions and Dependabot. Store the two triage model keys in Actions only.

| Task | OpenAI key name | Repository secret |
| --- | --- | --- |
| Code review | CI · Obi-Wan · Code Review | `OBI_WAN_OPENAI_API_KEY` |
| Build review | CI · Lint Eastwood · Build Review | `LINT_EASTWOOD_OPENAI_API_KEY` |
| Security review | CI · RoboCop · Security Review | `ROBOCOP_OPENAI_API_KEY` |
| Security triage | CI · RoboCop · Security Triage | `ROBOCOP_TRIAGE_OPENAI_API_KEY` |
| Bookkeeping review | CI · Clerk Kent · Bookkeeping Review | `CLERK_KENT_REVIEW_OPENAI_API_KEY` |
| Issue triage | CI · Clerk Kent · Issue Triage | `CLERK_KENT_OPENAI_API_KEY` |

Each caller maps the task’s repository secret to the reusable workflow’s existing model key input. Keep `JUDEVERSE_PROJECT_TOKEN` in Actions for trusted board operations. Dependabot needs no project access.

Grant each investigation and AI triage job read access to Actions, checks, contents, deployments, issues, pull requests, security events, statuses and vulnerability alerts. Keep each caller in sync with [the review workflow](../.github/workflows/review-code.yml). The board-only job and publishers retain separate scopes. The secret gate shares Gitleaks rule IDs, paths and line numbers. Native GitHub secret scanning alerts require different credentials and are excluded. GitHub’s built-in token reads the caller’s evidence during preparation. Public Git fetches provide sibling snapshots. Unavailable administrative data stays unknown. Enable reviews only where filtered data and run summaries can be public.

The [collector](../.github/actions/run-ai-review/review-evidence.js) limits each job to 80 file requests and 64 MiB of successful downloads. Job logs have a 4 MiB download limit and retain the final 96,000 characters after filtering. An archive can be up to 16 MiB, with up to 256 entries, 2 MiB per member and 8 MiB of expanded content. No archive paths are extracted. Previously generated review material, private keys and unsupported file formats are withheld. Automated filtering cannot guarantee that arbitrary test output is safe to disclose.

Reviewers have no live infrastructure or production database credentials.

### Agent switches

In each calling repository, open **Settings → Secrets and variables → Actions → Variables**. Each group runs only when its switch is `true`. Configure both triage credentials before enabling triage.

| Group | Enabled | Model | Reasoning effort |
| --- | --- | --- | --- |
| All four PR reviewers and their web searches | `AGENT_HUB_PR_REVIEW_ENABLED` | `AGENT_HUB_PR_REVIEW_MODEL` | `AGENT_HUB_PR_REVIEW_REASONING_EFFORT` |
| Clerk Kent issue triage and RoboCop security triage | `AGENT_HUB_TRIAGE_ENABLED` | `AGENT_HUB_TRIAGE_MODEL` | `AGENT_HUB_TRIAGE_REASONING_EFFORT` |

Before switching AgentHub to shared triage settings, set all three `AGENT_HUB_TRIAGE_*` variables in every caller. Verify both triage workflows on `main` before removing the previous issue and security triage variables.

Blank model and effort settings use [`gpt-6-luna` and `medium`](../agents/shared/core/scripts/openai.js). Change either variable for the next run. Choose a model that all keys in the group can access and that supports the required tools and structured output. Use an effort the model supports from `none`, `low`, `medium`, `high`, `xhigh` or `max`. Invalid settings fail the task. Output limits stay in code.

Disabled tasks make no model calls. CI gates, security scans, public feedback submission and board intake run independently. Turning off triage pauses both issue classification and alert ticket updates. Turning off PR reviews also stops publication. Dependabot still needs four passing reviews on the current head.

## Clerk Kent issue intake

Django publishes app and MCP feedback as `clerk-kent-bookkeeper[bot]` and returns the original GitHub URL. The [issue intake workflow](../.github/workflows/triage-issues.yml) runs in the source repository using AgentHub’s shared code. GitHub supplies the repository identity. It reads the public issue from GitHub and checks the author, state and routing labels.

### GitHub issue intake

1. Verify that Infrastructure’s [board helper](https://github.com/VanillaIceCube/infrastructure/blob/main/.github/scripts/judeverse-project.js) is on `main` before using this workflow. Each repository calls AgentHub’s `triage-issues.yml` directly. Install Clerk Kent with Issues read/write and Metadata read in the six public [repositories](../agents/shared/core/scripts/judeverse.js). Search uses a read token. Writes are scoped to the issue repository or the pair being linked.
2. In each repository, set the Actions variable `CLERK_KENT_APP_ID=6069569` and the multiline PEM secret `CLERK_KENT_PRIVATE_KEY`. Keep `JUDEVERSE_PROJECT_TOKEN` for the board.
3. Create a separate restricted Responses API key named **CI · Clerk Kent · Issue Triage** in each repo’s existing OpenAI reviewer project. Store it as the repository Actions secret `CLERK_KENT_OPENAI_API_KEY`. Confirm `OPENAI_REVIEWERS_PROJECT_ID` matches that project. The originating repository pays for the full run, including cross-repo comparisons. Check project spending and filter [API usage](https://platform.openai.com/usage) by the dedicated key to distinguish issue triage from PR reviews.
4. After configuring both agents and retiring any previous Django feedback worker, enable [triage](#agent-switches) in that repository.
5. Open a ticket and follow **Triage · Issues · Clerk Kent** and its **Add issue to JudeVerse** job in the source repository. Verify the card and lane, missing Type, Priority, Domain, Size and assignment. Replay the same issue and confirm that existing choices, links and original text survive. Verify that RoboCop reports and newly generated parents skip the model step. Check both the native and board status on a generated parent. RoboCop handles its own metadata and remains eligible for relationships.

### Recovery and integrations

GitHub [suppresses the issue workflow](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow) for issues opened using a workflow’s default `GITHUB_TOKEN`. Use a GitHub App token to create the issue or send the same dispatch explicitly after publication. For a missed event or a failed run, check that [issue triage is enabled](#agent-switches), then use **Actions → Triage · Issues · Clerk Kent → Run workflow** on `main` in the original repository with only the issue number. A credential with the dispatch permission can also run the following command.

```sh
gh workflow run triage-issues.yml --repo VanillaIceCube/notoli --ref main -f number=123
```

Clerk Kent retries GitHub operations after 15 and 60 seconds. A failed classification stops the job, including during parent and sister matching. For ordinary issues, automatic retries reuse the plan in memory. A manual run classifies again and checks existing fields and links before writing. Verified branch URLs appear in the run log. Clerk Kent leaves the description and discussion alone. App and MCP feedback carries a hidden marker and the saved decision in the GitHub issue body. Retrying reconciles missing writes. Generated parents are marked separately and never initiate another classification. Simultaneous reports in separate issues can still race when creating a shared parent. Check for duplicates during daily triage.

### App repository settings

Enable posting in Actions with `DJANGO_PUBLIC_FEEDBACK_ENABLED=true`, `CLERK_KENT_APP_ID`, and `CLERK_KENT_PRIVATE_KEY`. Create the `user-feedback` label first. Django returns the link directly. Submitting the same report again creates another issue.

For cutover, [retire the old feedback service](https://github.com/VanillaIceCube/infrastructure/blob/main/deploy/README.md#retire-the-feedback-service) and record any unfinished issue numbers. Coordinate each app release with its caller update to avoid running both classifiers. Retry any issues opened during the switch by number. Once verified, remove the obsolete deployment settings `FEEDBACK_TRIAGE_ENABLED`, `FEEDBACK_TRIAGE_MODEL` and `FEEDBACK_SEARCH_REPOS`. Keep the GitHub App credentials in the app for posting. Store the issue triage key only in Actions.

Verify product and shared reports from the app and MCP. Confirm the returned URLs still resolve, the original submission is preserved, matching reports share one eligible parent and reciprocal peer links, and new parents have Backlog on both the issue and its project card.
