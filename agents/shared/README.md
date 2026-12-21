# Shared agent code

Put an operation here when several agents use it. Pass each agent’s decisions into the shared code. Keep imports of individual agents and GitHub Actions out of this directory.

## Core

[Core scripts](core/scripts/) provide the [prompt loader](core/scripts/prompts.js), GitHub and OpenAI clients and the list of participating repositories. Both review and triage use them.

## Pull requests

The [shared action](../../.github/actions/run-codex-review/) prepares read-only Git, CI and artifact access. [Shared prompts](review/prompts/) guide the investigation. The [review configuration](review/config/) defines tool access and the verdict format. The [verdict validator](review/scripts/validate-verdict.js) checks the result and approval eligibility. The [publisher](../../.github/actions/publish-ai-review/) verifies added lines and checks the live revisions before writing.

## Issue triage

The [alert grouping request](triage/scripts/request.js) defines model settings and reports usage for RoboCop. [Triage scripts](triage/scripts/) read issues, verify planning fields, attach parents and check links in both directions. [Clerk Kent](../clerk-kent/README.md) and [RoboCop](../robo-cop/README.md) decide which updates to request.

## Verification

[Tests](tests/) mirror these three directories. Keep fixtures alongside them. [Run locally](../../docs/SETUP.md#-local-development)
