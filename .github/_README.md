# GitHub setup and workflows

AgentHub maintains the workflows and actions that JudeVerse repositories call for pull request reviews and security alert triage. Each caller owns its triggers, credentials, and decision to publish.

## 🚦 Before your first pull request

Use Node.js 24 and run the unit and integration suites from the repository root. The tests use fixtures for pull requests, model responses, and GitHub clients. [Local checks](workflows/README.md#-local-checks)

## ⚙️ Repository setup

- **Calling a reviewer.** Choose the reusable workflow for code, build, or security review. Supply its named inputs and secrets from the calling repository. Keep each reviewer's GitHub App and OpenAI credentials separate. [Workflow entry points](workflows/README.md#-reviewers-and-alert-triage)
- **Enabling publication.** Start with a preview, compare the result on the same pull request commit, then enable publication in the caller. [Preview and cutover](workflows/README.md#-preview-and-cutover)
- **Dependency updates.** Dependabot checks GitHub Actions and the npm packages under `.github/` weekly. [Dependabot configuration](dependabot.yml)

## 🧪 Checks

On pull requests to `main`, AgentHub lints workflows, audits permissions and action references, and runs the reviewer and alert tests. It calls Infrastructure for CodeQL, secret scanning, and dependency review. The `Required CI` job collects those results. [CI workflow](workflows/ci-orchestrator.yml)

## 📚 Reference

- [Reviewer and alert actions](actions/README.md) — inputs, permissions, and publishing behavior.
- [Repository guide](../AGENTS.md) — ownership and contribution conventions.
