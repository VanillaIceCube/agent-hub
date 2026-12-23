# Shared agent code

Put reusable capabilities here, even when only one workflow currently has permission to use them. Pass each agent’s decisions into the shared code. Keep imports of individual agents and GitHub Actions out of this directory.

## Core

[Core scripts](core/scripts/) provide the [prompt loader](core/scripts/prompts.js), GitHub and OpenAI clients and the list of participating repositories. Both review and triage use them.

[Tools](core/tools/) are capabilities an agent can invoke. The [review runner](review/scripts/investigate.js) registers the same set for all three reviewers. The calling workflow supplies the evidence and credentials.

| Module | Capability |
| --- | --- |
| [Git](core/tools/git.js) | Read diffs, files, history and blame. Search pinned revisions across JudeVerse. |
| [Evidence](core/tools/evidence.js) | Read the evidence index, job reports, security results and verified artifacts. |
| [Repository](core/tools/repository.js) | Look up the caller’s current scan, repository settings or CI evidence during triage. |
| [Context7](core/tools/context7.js) | Resolve any package name or query a known library ID directly. |
| [Web search](core/tools/web-search.js) | Search any public topic or domain in a separate request without review history. |

## Pull requests

The [shared action](../../.github/actions/run-ai-review/) prepares Git, CI and artifact evidence. [OpenCode](core/scripts/opencode-container.js) runs in an offline container with disposable copies of the base and head. Its [local session](core/scripts/opencode-session.js) can use native tools to test a hypothesis. The runner supplies the [shared tools over MCP](core/scripts/tool-server.js) and tracks coverage against the original patch.

[Shared prompts](review/prompts/) guide the investigation. The [review configuration](review/config/) defines the verdict format. The [verdict validator](review/scripts/validate-verdict.js) checks the result and approval eligibility. The [publisher](../../.github/actions/publish-ai-review/) verifies added lines and checks the live revisions before writing.

Each PR reviewer can inspect [major upgrade releases](review/scripts/get-major-upgrade-evidence.js) and [auto-merge evidence](review/scripts/get-auto-merge-evidence.js) when relevant. Infrastructure skips the auto-merge lookup. The [scanner reader](review/scripts/get-security-evidence.js) collects evidence separately from the [CodeQL coverage assessment](review/scripts/evaluate-codeql-results.js). All three reviewers see the same filtered details. RoboCop uses the assessment to decide whether a security approval is possible.

## Issue triage

The [GitHub App helper](triage/scripts/issue-app.js) verifies the caller’s identity and limits issue access to JudeVerse. Callers can [search for candidates](triage/scripts/issue-candidates.js), [read issues and comments](triage/scripts/issue-reader.js), [verify a published branch](triage/scripts/find-issue-branch.js) and [collect alerts](triage/scripts/collect-alerts.js) with their own credentials. Each task receives only the data its workflow supplies.

The [triage runner](triage/scripts/triage-runner.js) starts a [shared OpenCode session](core/scripts/opencode-runner.js) on the caller’s event revision and reports usage for Clerk Kent and RoboCop. [Triage scripts](triage/scripts/) read issues, verify planning fields, attach parents and check links in both directions. [Clerk Kent](../clerk-kent/README.md) and [RoboCop](../robo-cop/README.md) decide which updates to request.

## Verification

[Tests](tests/) mirror these three directories. Keep fixtures alongside them. [Run locally](../../docs/SETUP.md#-local-development)
