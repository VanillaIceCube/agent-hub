# 👓 Clerk Kent

Clerk Kent fills missing planning fields and links related work when a GitHub issue opens. For public app and MCP feedback, Django creates the issue and returns its URL. Triage runs separately when the source repository [enables issue triage](../../docs/SETUP.md#agent-switches). His [mild-mannered reporter persona](prompts/persona.md) guides how he checks facts and describes impact. Ticket fields stay searchable and free of fictional details.

## Issue triage

Infrastructure adds the issue to the JudeVerse board and calls the [intake workflow](../../.github/workflows/triage-issues.yml). [Routing](triage/scripts/triage-issue.js) skips RoboCop reports and checks the board status of generated parents without calling the model. Reopening an issue only runs board intake.

For eligible issues, the [classifier](triage/scripts/classify-issue.js) sends the issue and related candidates with [system instructions](triage/prompts/system.md). The [gh-aw workflow](../shared/triage/agent-triage.md) uses Clerk Kent’s Actions key and can consult public documentation. A separate job validates the decision against the current report. [Planning](triage/scripts/issue-planning.js) fills gaps, and [relationship checks](triage/scripts/link-related-issues.js) preserve existing links.

## Verification

The [triage tests](tests/triage/) cover author checks, owner edits and interrupted updates. To finish a missed run, [rerun Triage Project](../../docs/SETUP.md#recovery-and-integrations) with the existing issue number. Submitting the feedback again creates a new issue. [Run locally](../../docs/SETUP.md#-local-development)
