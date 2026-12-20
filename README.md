# 🧙 AgentHub

**Pull request reviews and issue triage for JudeVerse repositories**

AgentHub’s [four agents](docs/AGENT_ROSTER.md) review pull requests, track security alerts and triage new issues. Each participating repository controls when the workflows
run, supplies its credentials, and owns the resulting issues. The JudeVerse
applications using these workflows include [Notoli](https://github.com/VanillaIceCube/notoli), [MacroMapper](https://github.com/VanillaIceCube/macromapper), and [Mera Mera no Mi Chest](https://github.com/VanillaIceCube/mera-mera-no-mi-chest).

## ✨ Features

- [Clerk Kent](docs/SETUP.md#github-issue-intake) fills missing fields and connects related work when an issue opens.
- Code reviews covering diffs, prior feedback, and major dependency upgrades.
- Build reviews with lint and test results for the current commit.
- Security reviews of scan coverage, dependency changes, malware findings, and secret scan results.
- GitHub issue tracking for new, updated, and resolved security alerts.
- Previews of proposed reviews and issue updates before publication.

## 🚀 Tech stack

- All four agents and their tests use Node.js 24.
- [PR reviewers](docs/MAINTENANCE.md#codex-review-operations) use Codex through GitHub Agentic Workflows. [Triage and specialist answers](agents/shared/triage/codex-triage.md) run through the same engine. Infrastructure owns CI policy, scanners and release automation.
- **Automation:** GitHub Actions reusable workflows and GitHub Apps.

## 📚 Documentation

- **[Architecture](docs/ARCHITECTURE.md):** See how the components fit together.
- **[Agent guide](AGENTS.md):** Follow the working agreements.
- [Agent roster](docs/AGENT_ROSTER.md) links each agent to its guide and workflows.
- **[Tickets](docs/TICKETS.md):** Write and update tickets.
- **[Setup](docs/SETUP.md):** Configure the repository.
- **[Workflows](docs/WORKFLOWS.md):** Follow the pipelines.
- <a id="-reviewers-and-alert-triage"></a><a id="-preview-and-cutover"></a><a id="-local-checks"></a>**[Maintenance](docs/MAINTENANCE.md):** Maintain the automation.
- **[Changelog](CHANGELOG.md):** See what changed.

## 📜 License

[Modified MIT License (Non-Commercial Use Only)](LICENSE.md).
Commercial use requires separate permission from the copyright holder.
