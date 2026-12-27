# 🔄 AgentHub workflows

<a id="agenthub-workflows"></a>

See [agent switches](SETUP.md#agent-switches) to enable issue triage, alert triage or PR review publication for a repository.

## New GitHub issues

| Workflow | When it runs | What it does |
| --- | --- | --- |
| [`triage-issues.yml`](../.github/workflows/triage-issues.yml) | Opened or reopened issue, manual run by number or direct call from another repository | Clerk Kent adds opened and reopened issues to JudeVerse with the [Infrastructure helper](https://github.com/VanillaIceCube/infrastructure/blob/main/.github/scripts/judeverse-project.js). Eligible new issues and manual runs can receive classification, missing fields and related links. |
| [`triage-security.yml`](../.github/workflows/triage-security.yml) | Called by scheduled or manual alert workflows | RoboCop groups CodeQL and Dependabot alerts, updates remediation tickets, links related fixes and closes resolved tickets. |

The board job runs even when AI triage is off. RoboCop tickets still reach the board. Clerk Kent skips their field updates but can link them to other issues. A generated parent gets a project status check. Neither path needs a model call. [Setup and manual retries](SETUP.md#github-issue-intake)

## AI reviews

Each repository’s CI orchestrator calls [code review](../.github/workflows/review-code.yml), [build review](../.github/workflows/review-build.yml), [security review](../.github/workflows/review-security.yml) and [bookkeeping review](../.github/workflows/review-bookkeeping.yml) directly. When [enabled](SETUP.md#agent-switches), the four reviewers start in parallel on same-repository PRs after the applicable checks finish, so each gets the same results and reports. The diagram below shows AgentHub’s own dependencies.

Each workflow runs one independent OpenCode review on a fresh runner. The [shared action](../.github/actions/run-ai-review/action.yml) selects the role’s instructions and prepares the evidence index. Reviewers can write reproductions and run tests in an offline copy. These results supplement the required CI checks. Reviewers cannot publish their edits, read PR conversations or share verdicts. An investigation has a 25-minute job limit. Each reviewer uses its own API key and can incur model and web search charges. [Configuration](SETUP.md#ai-reviews)

| Evidence | How to inspect it |
| --- | --- |
| Git | The bare repository under `subject/` has `pr-base` and `pr-head`. Each other repository has a separate `main` snapshot under `siblings/`. Their revisions appear in `evidence.json`. |
| GitHub | Read the evidence index for the target PR, linked closing issues and fields, rules, protection, Actions permissions, recent releases and deployments. Missing permission is recorded separately from missing data. |
| Checks | The index lists runs on the same head and jobs from the current CI run across attempts. Look in `evidence/job-*.json` for check summaries, annotations and log tails. Review jobs are excluded. All reviewers see filtered CodeQL results, vulnerability and malware reports, and open CodeQL and Dependabot alerts. Gitleaks reports include only rule IDs and locations, with up to 100 entries. Raw secret logs and artifacts are excluded. |
| Artifacts | Browse the inventory across matching runs. The current CI run and recognized release workflows can supply digest-verified archives. Read `evidence/artifact-*.json` for filtered text, reports, manifests and nested Playwright trace text. Screenshots, videos and other unsupported binaries appear in the inventory only. Retry artifacts without an attempt ID are historical context. Never infer a passing check from missing evidence. |
| Public research | Search [the web](../agents/shared/core/tools/web-search.js) by topic or site. [Context7](../agents/shared/core/tools/context7.js) accepts any library name or known ID. Keep private data out of both tools’ queries. |

The reviewer must open the evidence index and the start of a patch. A verified blocking finding can stop the review early. To pass, the reviewer must retrieve every patch page, either across the whole PR or for each changed path. A fresh job [validates the review](../.github/actions/publish-ai-review/action.yml) against the event’s base and head, checks eligibility and verifies that each inline finding points to an added line. [Clerk Kent](../agents/clerk-kent/README.md#bookkeeping-review) can cite an unchanged passage in the review body. The Actions summary separates the proposed verdict from the check outcome, lists blocking checks and shows whether publication was confirmed.

| Verdict | Reviewer check | GitHub review |
| --- | --- | --- |
| `APPROVE` | Pass | Approves the reviewed revision. |
| `COMMENT` | Pass | Posts optional feedback on added lines and puts PR-wide suggestions below the scorecard. |
| `REQUEST_CHANGES` | Fail | Requests changes with verified blockers, including Clerk Kent’s off-diff findings. |
| `INCOMPLETE` | Fail | Reports missing evidence in Actions without publishing a review. |

If bookkeeping fails, Clerk Kent reports the failed step and any verified updates, and the check fails. An approval becomes a comment. Existing blocking findings still request changes. A stale PR revision prevents delivery.

Both passing verdicts require a complete review and the same supporting evidence. Stale revisions and invalid results fail the check. A comment leaves existing review threads and change requests untouched. Required CI still evaluates every gate. For Dependabot, Infrastructure verifies all four native reviews and checks the run, head and attempt marker on suggestions.

<a id="on-pull-requests"></a>

### Shared reads and separate decisions

All five AI jobs have the same read permissions in the calling repository. A model never receives the GitHub token. An unavailable source is an evidence gap.

| Task | Evidence available to the model | Decision |
| --- | --- | --- |
| Code, build and security reviews | The same PR snapshots, configuration, current CI logs, verified text artifacts, filtered scan reports and repository alerts | Obi-Wan reviews correctness and major upgrades, Lint Eastwood evaluates the build, and RoboCop evaluates security. |
| Issue and alert triage | The current issue or feed, the caller’s event snapshot and a [repository lookup](../agents/shared/core/scripts/repository-evidence.js) for CodeQL, Dependabot, rules, protection, Actions permissions or recent CI runs | Clerk Kent classifies and links issues. RoboCop groups alerts and maintains remediation tickets. |

Clerk Kent and RoboCop start independent OpenCode sessions for eligible issues and nonempty alert feeds. Each session can inspect the caller’s code and request current evidence. Empty feeds still reconcile existing tickets. The first 100 open alerts per feed are available for context. Reconciliation still reads its entire selected feed. The two task-specific GitHub Apps keep their own write scopes.

## 🔍 On pull requests

```mermaid
flowchart TD
    pr["PR to main<br/>Opened, updated, reopened or ready for review"]
    subgraph gates["Independent gates"]
        lints["Lints<br/>Actionlint and workflow permission audit"]
        tests["Tests<br/>Agents and shared actions"]
        build["Build<br/>No application build required"]
        codeql["CodeQL<br/>Analyze languages present in the tree<br/>and verify scoped analyzer results"]
        secrets["Secret scan<br/>Gitleaks"]
        dependencies["Vulnerability<br/>GitHub Dependency Review"]
        pr_malware["Malware<br/>Check added and changed dependency versions"]
    end
    subgraph outcome["CI result"]
        result["Required CI<br/>Require all gates and applicable reviews"]
    end
    subgraph reviews["Enabled reviewers for same-repository PRs"]
        code_review["Obi-Wan Code-nobi"]
        build_review["Lint Eastwood"]
        security_review["RoboCop"]
        bookkeeping_review["Clerk Kent"]
    end
    pr --> lints
    pr --> tests
    pr --> build
    pr --> codeql
    pr --> secrets
    pr --> dependencies
    pr --> pr_malware
    lints & tests & build & codeql & secrets & dependencies & pr_malware --> code_review & build_review & security_review & bookkeeping_review
    lints & tests & build & codeql & secrets & dependencies & pr_malware & code_review & build_review & security_review & bookkeeping_review --> result
    result --> pr_status["PR status<br/>Checks and review results"]
```

<a id="pr-ci-completion-and-pushes"></a>

## 🚀 PR CI completion and pushes

```mermaid
flowchart TD
    subgraph policy["When PR CI completes"]
        run["CI run completes"] --> success{"Successful PR run?"}
        success -->|No| skip["Skip Dependabot policy evaluation"]
        success -->|Yes| evaluate["Check the current PR head and evaluate Dependabot Policy"]
        evaluate --> eligible{"Eligible Dependabot PR to main<br/>with passing checks and reviews?"}
        eligible -->|Yes| enable["Request native auto-merge for the expected head"]
        eligible -->|No| normal["Do not request auto-merge"]
    end
    subgraph mainPush["When main receives a push"]
        main["Push to main"] --> scan["Full CodeQL scan"]
        scan --> upload["Upload results to GitHub Code Scanning"]
    end
```

<a id="scheduled-runs"></a>

## ⏰ Scheduled runs

```mermaid
flowchart TD
    midnight["Midnight Pacific every day"] --> codeql["Alert · CodeQL"]
    midnight --> vuln["Alert · Vulnerability"]
    midnight --> malware["Alert · Malware"]
    codeql --> scan["Gate · CodeQL<br/>Full scan and upload"]
    codeql --> feed["Read open code-scanning alerts"]
    vuln --> deps["Read Dependabot vulnerabilities"]
    malware --> advisory["Classify malware advisories"]
    feed & deps & advisory --> triage["RoboCop reconciles each feed<br/>with issues in the calling repo"]
    triage -->|Published active tickets| match["Compare source alerts and fixes<br/>across JudeVerse"]
    match -->|Missing pairs| link["Add Related to links<br/>and verify both issues"]
```
