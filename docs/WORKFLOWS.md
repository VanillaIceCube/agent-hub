# 🔄 AgentHub workflows

<a id="agenthub-workflows"></a>

See [agent switches](SETUP.md#agent-switches) to enable issue triage, alert triage or PR review publication for a repository.

## New GitHub issues

| Workflow | When it runs | What it does |
| --- | --- | --- |
| [`triage-project.yml`](../.github/workflows/triage-project.yml) | Issue opened or reopened, or manual run by number | [Infrastructure](https://github.com/VanillaIceCube/infrastructure/blob/main/.github/workflows/triage-project.yml) adds opened and reopened issues to the JudeVerse board. It calls Clerk Kent for opened issues and manual runs. |
| [`triage-issues.yml`](../.github/workflows/triage-issues.yml) | Called by Triage Project | Clerk Kent classifies one eligible issue, fills missing fields and links related work. All model calls use the source repository’s reviewer project, including app and MCP feedback. |
| [`triage-security.yml`](../.github/workflows/triage-security.yml) | Called by scheduled or manual alert workflows | RoboCop groups CodeQL and Dependabot alerts, updates remediation tickets, links related fixes and closes resolved tickets. |

RoboCop tickets still reach the board. Clerk Kent skips their field updates but can link them to other issues. A generated parent gets a project status check. Neither path needs a model call. [Setup and manual retries](SETUP.md#github-issue-intake)

## Codex reviews

Each repository’s CI orchestrator calls [code review](../.github/workflows/review-code.yml), [build review](../.github/workflows/review-build.yml) and [security review](../.github/workflows/review-security.yml) directly. It controls the timing. App code reviews wait for dependency scans. Build reviews follow lint and tests. Security reviews follow the applicable scanners. The diagram below shows Agent Hub’s own dependencies.

Each workflow runs one independent Codex session on a fresh runner. The [shared action](../.github/actions/run-codex-review/action.yml) selects the role’s instructions and prepares read-only tools and an evidence index. No reviewer reads PR conversations, receives another reviewer’s verdict or makes edits. An investigation has a 25-minute job limit. Each session can incur a separate charge. [Configuration](SETUP.md#codex-reviews)

| Evidence | How to inspect it |
| --- | --- |
| Git | The bare repository under `subject/` has `pr-base` and `pr-head`. Each other repository has a separate `main` snapshot under `siblings/`. Their revisions appear in `evidence.json`. |
| GitHub | Read the evidence index for the target PR, linked closing issues and fields, rules, protection, Actions permissions, recent releases and deployments. Missing permission is recorded separately from missing data. |
| Checks | The index lists runs on the same head and jobs from the current CI run across attempts. Look in `evidence/job-*.json` for check summaries, annotations and log tails. Review jobs are excluded. Only RoboCop gets scanner details, and secret scanning exposes status only. |
| Artifacts | Browse the inventory across matching runs. The current CI run and recognized release workflows can supply digest-verified archives. Read `evidence/artifact-*.json` for filtered text, reports, manifests and nested Playwright trace text. With the sandbox enabled, look for screenshot and video samples under `previewIfAvailable`. Unsupported binaries are inventoried only. Retry artifacts without an attempt ID are historical context. Never infer a passing check from missing evidence. |
| Public research | Use [domain-limited web search and Context7](../agents/shared/review/prompts/review.toml) with public technology names and versions. Keep source, log text and credentials out of queries. |
| Offline tests | When selected, use `run_check` for automation, frontend, backend, lint, build, MCP, database, Compose or Nginx checks. Run the database profile before using `scratch_sql`. Playwright gets its own disposable app at `http://127.0.0.1:3000`. See [sandbox limits](SETUP.md#codex-reviews). |

A fresh job [validates the review](../.github/actions/publish-ai-review/action.yml) against the event’s base and head, verifies each finding points to an added line and checks approval eligibility. Dry runs write the proposed review to the Actions summary. With publication enabled, the reviewer’s GitHub App posts a native review on that head. Requested changes, missing evidence required for approval, stale revisions and invalid results fail the reviewer check. Required CI independently evaluates all gates.

<a id="on-pull-requests"></a>

## 🔍 On pull requests

```mermaid
flowchart TD
    pr["PR to main<br/>Opened, updated, reopened or ready for review"]
    subgraph gates["Independent gates"]
        lint["Workflow lint<br/>Actionlint, permission audit,<br/>reviewer and triage tests"]
        codeql["CodeQL<br/>Analyze languages present in the tree<br/>and verify scoped analyzer results"]
        secrets["Secret scan<br/>Gitleaks"]
        dependencies["Vulnerability<br/>GitHub Dependency Review"]
        pr_malware["Malware<br/>Check added and changed dependency versions"]
    end
    subgraph outcome["CI result"]
        result["Required CI<br/>Require all gates and applicable reviews"]
    end
    subgraph reviews["Reviewers for same-repository PRs"]
        code_review["Obi-Wan Code-nobi"]
        build_review["Lint Eastwood"]
        security_review["RoboCop"]
    end
    pr --> lint
    pr --> codeql
    pr --> secrets
    pr --> dependencies
    pr --> pr_malware
    pr --> code_review
    lint --> build_review
    codeql & secrets & dependencies & pr_malware --> security_review
    lint & codeql & secrets & dependencies & pr_malware & code_review & build_review & security_review --> result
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
        evaluate --> eligible{"Eligible Dependabot PR to main<br/>with required checks and approvals?"}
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
    midnight["Midnight Pacific every day"] --> codeql["CodeQL Alert"]
    midnight --> vuln["Vulnerability Alert"]
    midnight --> malware["Malware Alert"]
    codeql --> scan["Full CodeQL scan and upload"]
    codeql --> feed["Read open code-scanning alerts"]
    vuln --> deps["Read Dependabot vulnerabilities"]
    malware --> advisory["Classify malware advisories"]
    feed & deps & advisory --> triage["RoboCop reconciles each feed<br/>with issues in the calling repo"]
    triage -->|Published active tickets| match["Compare source alerts and fixes<br/>across JudeVerse"]
    match -->|Missing pairs| link["Add Related to links<br/>and verify both issues"]
```
