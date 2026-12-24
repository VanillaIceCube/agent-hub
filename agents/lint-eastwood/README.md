# 🤠 Lint Eastwood

[Lint Eastwood](system.md) explains the build, lint and test results for the current pull request commit. The caller runs the checks and passes their results to the [build review workflow](../../.github/workflows/review-build.yml).

## Build review

The [instructions](review/prompts/prompt.md) direct Lint Eastwood to trace the first actionable failure using [shared CI evidence](../../docs/WORKFLOWS.md#ai-reviews). The reviewer reads the caller’s logs, annotations and artifacts. The rows follow **Lint**, **Tests**, **Build**. Approval requires all three gates to succeed and Build to confirm scope. A verified out-of-scope build gets a reason. Workflow failures belong to the gate that ran them.

## Verification

The [action tests](../../.github/tests/actions/run-ai-review.test.js) check approval eligibility. The [workflow tests](../../.github/tests/workflows/review-build.test.js) verify the reviewer’s identity and permissions.
