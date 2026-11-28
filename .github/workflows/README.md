# AgentHub workflows

Pull requests run workflow linting, CodeQL, dependency review and Gitleaks. AgentHub also scans `main` on push and at midnight Pacific. AgentHub uses Infrastructure’s `main` for CI and workflow validation. The scanner checks Actions workflows and the JavaScript, TypeScript and Python in the checkout. [CodeQL workflow](alert-codeql.yml)

## 🔎 Reviewers and alert triage

| Workflow | Identity | Evidence and result |
| --- | --- | --- |
| [Code review](review-code.yml) | Obi-Wan Code-nobi | Reads the PR diff and prior reviews. Major Dependabot updates also need primary-source upgrade evidence. |
| [Build review](review-build.yml) | Lint Eastwood | Reads lint and test statuses and their bounded logs. |
| [Security review](review-security.yml) | RoboCop | Reads CodeQL scope and results, dependency and malware reports, and the secret scan result. |
| [Security alert triage](triage-security.yml) | RoboCop | Reads one feed from the caller, matches alerts to existing issues, and creates, updates or closes tickets in that repository. |

These four entry points accept `workflow_call`. A PR reviewer uses the caller’s repository, PR number and exact head SHA. Callers follow AgentHub’s `main`. Each run loads its code and prompts from the commit GitHub selected for the workflow. The PR is checked out in `subject/` as review data. Keep each persona’s GitHub App and OpenAI credentials in the caller, together with its model, reasoning and token settings.

### 🚦 Preview and cutover

Call the workflow on `main` with the existing reviewer inputs and named secrets. The optional boolean `publish` defaults to `false`. A review preview uses the read-only App token, writes its proposed verdict and inline comments to the run summary, and fails on a blocking or unusable result. Alert previews validate the configured parent issue when a ticket needs one and report how many issues they would create, update or close. An online preview still uses the caller’s inference budget.

Compare the preview and the existing reviewer on the same PR head. To enable publication, set `publish: true` in that repository’s caller. Keep its job name, dependencies and fork exclusions. The publisher then mints a separate token for that repository and persona. A retry can finish reconciliation after a successful review write. Set `publish: false` to return one caller to preview. Revert a shared behavior change in AgentHub to roll it back for all callers. [Migration and rollback criteria](https://github.com/VanillaIceCube/agent-hub/issues/8)

Each repository schedules CodeQL, malware and vulnerability triage at midnight Pacific and can start any feed manually. All three pass the feed name to the same ticket workflow. CodeQL starts a full scan alongside its scheduled ticket run. A manual CodeQL run updates tickets by default and offers a scan-only checkbox. AgentHub uses its own RoboCop credentials and native issue fields when handling its own alerts. [CodeQL](alert-codeql.yml) · [Malware](alert-malware.yml) · [Vulnerability](alert-vulnerability.yml) · [Retired Jules workflows](https://github.com/VanillaIceCube/infrastructure/issues/117)

## 🧪 Local checks

From the repository root, run both suites with Node 24. Unit tests cover alert evaluation and issue reconciliation. Integration tests exercise the workflows and actions together using fixture pull requests, model responses and GitHub clients. [Unit tests](../tests/unit) · [Integration tests](../tests/integration)

```sh
npm ci --prefix .github --ignore-scripts --no-audit --no-fund
npm test --prefix .github
```
