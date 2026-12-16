# JudeVerse agent skills

Open Codex in the Agent Hub checkout to discover the skills under `.agents/skills`. To use them from other repositories, link each skill folder into `~/.agents/skills/` under its existing name. Windows directory junctions work for this. Invoke a skill by name in chat, for example `$audit-judeverse-issues Review agent-hub#38 and report any missing fields or links.`

## Issue management

- [manage-judeverse-issues](manage-judeverse-issues/SKILL.md) manages individual tickets and cross-repo links.
- [audit-judeverse-issues](audit-judeverse-issues/SKILL.md) applies the same rules across a repository or the shared board.

## Issue implementation

- [work-judeverse-issues](work-judeverse-issues/SKILL.md) takes assigned tickets through local implementation and preview in a numbered workspace.
- [parity-judeverse-issues](parity-judeverse-issues/SKILL.md) applies an approved source change to the template and relevant consumers for a second local review.

## Merge and deployment

- [merge-judeverse-issues](merge-judeverse-issues/SKILL.md) coordinates review waves across linked PRs, merges approved work to main, audits the tickets, and releases the workspace.
- [deploy-judeverse-issues](deploy-judeverse-issues/SKILL.md) promotes main to production, verifies the running release, rotates old service images, and closes delivered tickets.

## Frontend

- [create-ui-mockups](create-ui-mockups/SKILL.md) creates interactive mockups for comparing proposed layouts.
- [preview-live-ui](preview-live-ui/SKILL.md) opens the running app at desktop and phone sizes and mirrors interactions between the two views.
- [preview-ui-states](preview-ui-states/SKILL.md) builds a searchable Playwright gallery of desktop and phone screenshots for each app state using simulated data.
