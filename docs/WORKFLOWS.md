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

## Manual Codex preview

Run [Codex review preview](../.github/workflows/preview-code.yml) on Agent Hub `main`. Supply the repository name without its owner, PR number and full head SHA. Choose Obi-Wan (default), Lint Eastwood, RoboCop or all three. The optional offline sandbox starts disabled. Use a same-repository PR targeting `main` in one of the six public JudeVerse repositories. A closed PR works for historical comparison.

Each [review job](../.github/workflows/preview-review.yml) runs independently on a fresh runner. It uses the selected persona’s key and allows 15 minutes for Codex within a 25-minute job. Selecting all three can incur three model charges. The existing Responses API output-token setting does not cap these sessions. [Credentials and optional inputs](SETUP.md#codex-preview)

| Evidence | How to inspect it |
| --- | --- |
| Git | The bare repository under `subject/` has `pr-base` and `pr-head`. Each other repository has a separate `main` snapshot under `siblings/`. Their revisions appear in `evidence.json`. |
| GitHub | Read the evidence index for the target PR, linked closing issues and fields, rules, protection, Actions permissions, recent releases and deployments. Missing permission is recorded separately from missing data. |
| Checks | The index lists runs on the same head and the applicable CI jobs across attempts. Look in `evidence/job-*.json` for check summaries, annotations and log tails. Review jobs are excluded. Only RoboCop gets scanner details, and secret scanning exposes status only. |
| Artifacts | Browse the inventory across matching runs. Approved CI and release workflows can supply digest-verified archives. Read `evidence/artifact-*.json` for filtered text, reports, manifests and nested Playwright trace text. With the sandbox enabled, look for screenshot and video samples under `previewIfAvailable`. Unsupported binaries are inventoried only. Retry artifacts without an attempt ID are historical context. Never infer a passing check from missing evidence. |
| Public research | Use [domain-limited web search and Context7](../agents/shared/review/prompts/preview.toml) with public technology names and versions. Keep source, log text and credentials out of queries. |
| Offline tests | When selected, use `run_check` for automation, frontend, backend, lint, build, MCP, database, Compose or Nginx checks. Run the database profile before using `scratch_sql`. Playwright gets its own disposable app at `http://127.0.0.1:3000`. See [sandbox limits](SETUP.md#codex-preview). |

A separate job checks the revisions, result format and finding locations, then renders the proposed review as text in the Actions summary. A successful preview can contain a request for changes. Incomplete reviews, invalid results and changed revisions fail the preview. Compare the live reviewer and the preview on the same revisions. Record actual defects, false positives, runtime and usage on [Agent Hub #7](https://github.com/VanillaIceCube/agent-hub/issues/7). Cancel a manual run to stop it. The preview cannot publish, satisfy Required CI or change the live publishing switch.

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
