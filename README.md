# 🤖 AgentHub

**Shared AI reviewers and security alert triage for JudeVerse repositories**

AgentHub maintains the agents, prompts, and GitHub Actions that review pull requests
and track security alerts. Each participating repository controls when the workflows
run, supplies its credentials, and owns the resulting issues.

## ✨ Features

- Code reviews that consider the diff, prior feedback, and evidence for major dependency upgrades.
- Build reviews that summarize lint and test results for the current commit.
- Security reviews that check scan coverage, dependency changes, malware findings, and secret scan results.
- Security alert triage that opens, updates, and closes GitHub issues as findings change.
- Preview runs that let maintainers inspect proposed reviews and issue updates before publishing.

## 🚀 Tech stack

- **Automation:** GitHub Actions reusable workflows and GitHub Apps.
- **Runtime and testing:** JavaScript, Node.js 24, and the Node.js test runner.
- **AI reviews:** OpenAI Responses API with prompts and settings for each reviewer.

## 📚 Documentation

- [GitHub setup and workflows](.github/_README.md) — first-PR setup, configuration, and automation.
- <a id="-reviewers-and-alert-triage"></a>[Reviewer and alert workflows](.github/workflows/README.md#-reviewers-and-alert-triage) — reviewer roles, caller credentials, and alert schedules.
- <a id="-preview-and-cutover"></a>[Preview and cutover](.github/workflows/README.md#-preview-and-cutover) — preview runs, publishing, and rollback.
- [Reviewer and alert actions](.github/actions/README.md) — action inputs, permissions, and review behavior.
- <a id="-local-checks"></a>[Local checks](.github/workflows/README.md#-local-checks) — commands for the unit and integration suites.
- [Changelog](CHANGELOG.md) — project updates.

## 📜 License

[Modified MIT License (Non-Commercial Use Only)](LICENSE.md).
Commercial use requires separate permission from the copyright holder.
