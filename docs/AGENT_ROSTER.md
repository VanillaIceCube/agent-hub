# 🧙 Agent roster

| Agent | Responsibilities |
| --- | --- |
| **[⚔️ Obi-Wan Code-nobi](../agents/obi-wan/)** | <ul><li>Reviews the pull request diff and prior feedback for defects, design issues, and missing tests. [Code review](../.github/workflows/review-code.yml)</li><li>Checks major Dependabot upgrades for breaking changes using upstream release notes and migration guides. [Upgrade evidence](../agents/obi-wan/review/scripts/get-major-upgrade-evidence.js)</li></ul> |
| **[🤠 Lint Eastwood](../agents/lint-eastwood/)** | <ul><li>Reviews lint, test, and build results for the current pull request commit. Uses the CI logs to explain failures and identify what needs fixing. [Build review](../.github/workflows/review-build.yml)</li></ul> |
| **[🤖 RoboCop](../agents/robo-cop/)** | <ul><li>Reviews pull requests for security risks using CodeQL coverage and results, dependency and malware reports, and secret scan results. [Security review](../.github/workflows/review-security.yml)</li><li>Creates GitHub tickets from scheduled security alerts in the calling repository. Updates matching tickets and closes resolved or superseded ones. [Alert triage](../.github/workflows/triage-security.yml)</li></ul> |
| **[👓 Clerk Kent](../agents/clerk-kent/)** | <ul><li>Processes public feedback after Django creates the issue and returns its link.</li><li>Triages new JudeVerse issues, fills missing planning fields and connects related work. Clerk Kent can link RoboCop tickets. RoboCop manages their fields. [Issue intake](SETUP.md#github-issue-intake)</li></ul> |
