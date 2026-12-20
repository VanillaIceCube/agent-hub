# Shared agent code

Put an operation here when several agents use it. Pass each agent’s decisions into the shared code. Keep imports of individual agents and GitHub Actions out of this directory.

## Core

[Core scripts](core/scripts/) provide the GitHub client and the list of participating repositories. Both review and triage use them.

## Pull requests

[Review scripts](review/scripts/) number diffs, check App identity, validate verdicts and place comments. [Shared instructions](review/prompts/codex.md) define how Codex requests evidence and submits one draft. The [Codex workflow source](review/agent-review.md) imports the [review tools](review/review-tools.md). [Rebuild the executable workflow](../../docs/MAINTENANCE.md#build-and-inspect) after changing either file.

## Issue triage

[Codex triage](triage/agent-triage.md) imports the [task tools](triage/triage-tools.md) for bounded decisions. [Triage scripts](triage/scripts/) read issues, verify planning fields, attach parents and check links in both directions. [Clerk Kent](../clerk-kent/README.md) and [RoboCop](../robo-cop/README.md) decide which updates to request.

## Verification

[Tests](tests/) mirror these three directories. Keep fixtures alongside them. [Run locally](../../docs/SETUP.md#-local-development)
