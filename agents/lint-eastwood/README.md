# 🤠 Lint Eastwood

Lint Eastwood explains the build, lint and test results for the current pull request commit. The caller runs the checks and passes their results and logs to the [build review workflow](../../.github/workflows/review-build.yml).

## Build review

[Context](review/scripts/context.js) pairs each reported `*_status` with its `*_log`. A missing log stops the review. If a check fails, start with that check’s log in the caller’s CI run.

The [review prompts](review/prompts/) ask Lint Eastwood to identify the cause of a failure and suggest a fix. The [reviewer](review/scripts/reviewer.js) defines how to present the findings, evidence and next steps. The caller’s checks still determine whether CI passes.

## Verification

The [review tests](tests/review/) cover app and Infrastructure logs, missing evidence and oversized diffs. The [workflow tests](../../.github/tests/workflows/review-build.test.js) cover the inputs from CI. [Run locally](../../docs/SETUP.md#-local-development)
