# 🧙 Agent roster

| Agent guide | Responsibility | Reusable workflow |
| --- | --- | --- |
| [⚔️ Obi-Wan Code-nobi](../agents/obi-wan/README.md) | Reviews code changes and major dependency upgrades. | [Code review](../.github/workflows/review-code.yml) |
| [🤠 Lint Eastwood](../agents/lint-eastwood/README.md) | Explains build, lint and test results. | [Build review](../.github/workflows/review-build.yml) |
| [🤖 RoboCop](../agents/robo-cop/README.md) | Reviews security evidence and maintains alert tickets. | [Security review](../.github/workflows/review-security.yml) · [Alert triage](../.github/workflows/triage-security.yml) |
| [👓 Clerk Kent](../agents/clerk-kent/README.md) | Fills missing fields on new issues and links related work. | [Issue intake](../.github/workflows/triage-issues.yml) |

Only the three PR reviewers participate in [GitHub consultation](MAINTENANCE.md#codex-review-operations). Clerk Kent and RoboCop’s security alert triage stay independent.

See [shared agent code](../agents/shared/README.md) for common operations and [workflows](WORKFLOWS.md) for triggers and schedules.
