# 🧙 Agent roster

| Agent | Responsibilities |
| --- | --- |
| **⚔️ Obi-Wan Code-nobi** | <ul><li>Reviews the pull request diff and prior feedback for defects, design issues, and missing tests. [Code review](../.github/workflows/review-code.yml)</li><li>Checks major Dependabot upgrades for breaking changes using upstream release notes and migration guides. [Upgrade evidence](../.github/scripts/get-major-upgrade-evidence.js)</li></ul> |
| **🤠 Lint Eastwood** | <ul><li>Reviews lint, test, and build results for the current pull request commit. Uses the CI logs to explain failures and identify what needs fixing. [Build review](../.github/workflows/review-build.yml)</li></ul> |
| **🤖 RoboCop** | <ul><li>Reviews pull requests for security risks using CodeQL coverage and results, dependency and malware reports, and secret scan results. [Security review](../.github/workflows/review-security.yml)</li><li>Creates GitHub tickets from scheduled security alerts in the calling repository. Updates matching tickets and closes resolved or superseded ones. [Alert triage](../.github/workflows/triage-security.yml)</li></ul> |
