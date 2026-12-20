# 🔄 AgentHub workflows

<a id="agenthub-workflows"></a>

See [agent switches](SETUP.md#agent-switches) to enable issue triage, alert triage or PR review publication for a repository.

The `agent-` prefix groups compiled gh-aw workflows at the top of `.github/workflows/`. Edit the [review](../agents/shared/review/agent-review.md) or [triage](../agents/shared/triage/agent-triage.md) source and [rebuild the locks](MAINTENANCE.md#build-and-inspect). The `alert-`, `ci-`, `review-` and `triage-` prefixes describe the responsibilities of the hand-written workflows.

## New GitHub issues

| Workflow | When it runs | What it does |
| --- | --- | --- |
| [`triage-project.yml`](../.github/workflows/triage-project.yml) | Issue opened or reopened, or manual run by number | [Infrastructure](https://github.com/VanillaIceCube/infrastructure/blob/main/.github/workflows/triage-project.yml) adds opened and reopened issues to the JudeVerse board. It calls Clerk Kent for opened issues and manual runs. |
| [`triage-issues.yml`](../.github/workflows/triage-issues.yml) | Called by Triage Project | Clerk Kent classifies one eligible issue, fills missing fields and links related work. The scoped gateway key identifies the issue classifier. |
| [`triage-security.yml`](../.github/workflows/triage-security.yml) | Called by scheduled or manual alert workflows | RoboCop groups CodeQL and Dependabot alerts, updates remediation tickets, links related fixes and closes resolved tickets. |

[Codex triage](../agents/shared/triage/agent-triage.md) consumes a digest-bound task. The [task tools](../agents/shared/triage/triage-tools.md) read one evidence packet and return one decision. A separate job checks the decision against the current source. Empty feeds still reconcile resolved tickets without model use.

RoboCop tickets still reach the board. Clerk Kent skips their field updates but can link them to other issues. A generated parent gets a project status check. Neither path needs a model call. [Setup and manual retries](SETUP.md#github-issue-intake)

<a id="on-pull-requests"></a>

## 🔍 On pull requests

Each reviewer has a read-only evidence job, a [shared Codex draft](../agents/shared/review/agent-review.md), up to three optional [GitHub discussion rounds](../.github/workflows/review-handoff.yml) and a final job under the required check name. Infrastructure supplies the lint and test commands and enforces the required result. The caller retains the visible job names. The optional sandbox runs only on a manual dispatch. The PR graph below shows the prerequisites for Agent Hub. [Manual modes, handoffs and prerequisites](MAINTENANCE.md#codex-review-operations)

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
