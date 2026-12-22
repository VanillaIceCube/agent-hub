# 👓 Clerk Kent

Clerk Kent fills missing planning fields and links related work when a GitHub issue opens. For public app and MCP feedback, Django creates the issue and returns its URL. Triage runs separately when the source repository [enables issue triage](../../docs/SETUP.md#agent-switches).

## Issue triage

Each repository calls the [intake workflow](../../.github/workflows/triage-issues.yml) directly. Its first job adds opened and reopened issues to JudeVerse with Infrastructure’s shared board helper and the project token. This works even when AI triage is disabled. [Routing](triage/scripts/triage-issue.js) skips RoboCop reports and checks the board status of generated parents without calling the model. Reopening an issue only runs board intake.

For eligible issues, the [classifier](triage/scripts/classify-issue.js) sends the issue and [related candidates](../shared/triage/scripts/issue-candidates.js) with [Clerk Kent’s identity](system.md) and [classification rules](triage/prompts/prompt.md). The source repository pays for the run through its own Clerk Kent key. [Planning](triage/scripts/issue-planning.js) fills gaps, and [relationship checks](triage/scripts/link-related-issues.js) preserve existing links.

## Verification

The [triage tests](tests/triage/) cover author checks, owner edits and interrupted updates. To finish a missed run, [rerun issue triage](../../docs/SETUP.md#recovery-and-integrations) with the existing issue number. Submitting the feedback again creates a new issue. [Run locally](../../docs/SETUP.md#-local-development)
