# Shared agent code

Put an operation here when several agents use it. Pass each agent’s decisions into the shared code. Keep imports of individual agents and GitHub Actions out of this directory.

## Core

[Core scripts](core/scripts/) provide the GitHub and OpenAI clients and the list of participating repositories. Both review and triage use them.

## Pull requests

[Review scripts](review/scripts/) combine each reviewer’s evidence with earlier discussion and a numbered diff. They build the model request, validate the verdict and place comments. [Shared prompts](review/prompts/) cover review threads and gateway rules.

## Issue triage

[Triage scripts](triage/scripts/) read issues, verify planning fields, attach parents and check links in both directions. [Clerk Kent](../clerk-kent/README.md) and [RoboCop](../robo-cop/README.md) decide which updates to request.

## Verification

[Tests](tests/) mirror these three directories. Keep fixtures alongside them. [Run locally](../../docs/SETUP.md#-local-development)
