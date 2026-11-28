# GitHub setup and workflows

AgentHub maintains the workflows and actions that JudeVerse repositories call for pull request reviews and security alert triage. Each caller owns its triggers, credentials, and decision to publish.

## 🚦 Before your first pull request

Use Node.js 24 and run the unit and integration suites from the repository root. The tests use fixtures for pull requests, model responses, and GitHub clients. [Local checks](workflows/README.md#-local-checks)

## Ticket structure

| Part | What to record |
| --- | --- |
| Body | Keep the agreed goal, scope, remaining work, acceptance criteria, and verification steps current. A broad audit can stay one sentence until specific changes are agreed. |
| Decisions and pivots | At each decision or change of approach, record what changed, why, and any blocker or follow-up. Keep a short history of superseded decisions and identify proposals awaiting a decision. |
| Planning | Maintain the assignee, status, type, priority, domain, and size in the native issue fields. Preserve existing routing and labels. |
| Relationships | Link actual parents, dependencies, and related tickets. Use peer links for the same change in different repositories. |
| Development | Link the published working branch and reference the implementing PR. Use a closing link only when merging to `main` completes the ticket. |
| Completion | Record the PR or commit that reached `main` and the evidence that the acceptance criteria passed. |

**Example acceptance criterion** — A contributor can preview a reviewer against the current PR head and find the local verification command.

## ⚙️ Repository setup

- **Calling a reviewer.** Choose the reusable workflow for code, build, or security review. Supply its named inputs and secrets from the calling repository. Keep each reviewer's GitHub App and OpenAI credentials separate. [Workflow entry points](workflows/README.md#-reviewers-and-alert-triage)
- **Enabling publication.** Start with a preview, compare the result on the same pull request commit, then enable publication in the caller. [Preview and cutover](workflows/README.md#-preview-and-cutover)
- **Dependency updates.** Dependabot checks GitHub Actions and the npm packages under `.github/` weekly. [Dependabot configuration](dependabot.yml)

## 🧪 Checks

On pull requests to `main`, AgentHub lints workflows, audits permissions and action references, and runs the reviewer and alert tests. It calls Infrastructure for CodeQL, secret scanning, and dependency review. The `Required CI` job collects those results. [CI workflow](workflows/ci-orchestrator.yml)

## 📚 Reference

- [Reviewer and alert actions](actions/README.md) — inputs, permissions, and publishing behavior.
- [Repository guide](../AGENTS.md) — ownership and contribution conventions.
