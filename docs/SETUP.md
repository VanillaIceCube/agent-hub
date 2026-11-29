# AgentHub setup

## 💻 Local development

Use Node.js 24. From the repository root, install the locked dependencies for the reviewer and alert actions.

```sh
npm ci --prefix .github --ignore-scripts --no-audit --no-fund
```

## 🧪 Verify locally

Run `npm test --prefix .github` from the repository root. The unit and integration suites use fixture PRs, model responses and GitHub clients to exercise review publication and alert tracking. [Local checks](../.github/workflows/README.md#-local-checks)

## ⚙️ Repository settings

- **CI.** Pull requests to `main` run workflow linting, reviewer and triage tests, and shared security checks. The aggregate check is `Required CI`. Dependabot checks GitHub Actions and the npm packages under `.github/`. [Pipelines](../.github/_README.md#pipelines) · [Dependabot configuration](../.github/dependabot.yml)
- **AgentHub's own alerts.** Configure `ROBOCOP_APP_ID` and `OPENAI_REVIEWERS_PROJECT_ID` as repository variables. The alert callers supply the `ROBOCOP_PRIVATE_KEY` and `ROBOCOP_OPENAI_API_KEY` secrets to triage issues here. [Alert caller](../.github/workflows/alert-vulnerability.yml) · [Triage workflow](../.github/workflows/triage-security.yml)
- **Connecting a caller.** The calling repo supplies the selected workflow's named inputs and credentials. Preview a review on the same PR head before enabling publication in that caller. [Workflow interfaces](../.github/workflows/README.md#-reviewers-and-alert-triage) · [Preview and cutover](../.github/workflows/README.md#-preview-and-cutover)
