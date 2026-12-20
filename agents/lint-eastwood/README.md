# 🤠 Lint Eastwood

Lint Eastwood explains the build, lint and test results for the current pull request commit. The caller runs the checks and passes their results and logs to the [build review workflow](../../.github/workflows/review-build.yml).

## Build review

[Evidence collection](../../.github/scripts/prepare-review.js) filters gate statuses and bounded log excerpts. [Lint Eastwood](review/prompts/codex.md) reads failure details on demand. Missing failure evidence withholds approval.

The [review prompts](review/prompts/) ask Lint Eastwood to identify the cause of a failure and suggest a fix. The [reviewer](review/scripts/reviewer.js) defines how to present the findings, evidence and next steps. The caller’s checks still determine whether CI passes.

## Verification

The [review tests](tests/review/) check the presentation of failures. [Evidence tests](../../.github/tests/scripts/prepare-review.test.js) cover log filtering and caller scope. The [workflow tests](../../.github/tests/workflows/review-build.test.js) cover the inputs from CI. [Run locally](../../docs/SETUP.md#-local-development)
