# ⚔️ Obi-Wan Code-nobi

[Obi-Wan](system.md) reviews pull requests for defects, design problems and missing tests. The [code review workflow](../../.github/workflows/review-code.yml) supplies the exact base and head commits.

## Code review

The scorecard covers **Functionality**, **Reliability**, **Performance**, **Architecture**, **Parity** and **Maintainability**. Test coverage belongs under Reliability. Intentional differences between apps are valid.

The [review instructions](review/prompts/prompt.md) direct Obi-Wan to inspect the full patch, call sites, unchanged defaults and resolved dependency versions with [shared tools](../../docs/WORKFLOWS.md#ai-reviews). The app caller also supplies current vulnerability and malware results. Required CI evaluates those gates separately.

For a major Dependabot upgrade, Obi-Wan compares [upstream release evidence](../shared/review/scripts/get-major-upgrade-evidence.js) with how the repository uses the dependency. The [reviewer](review/scripts/reviewer.js) requires a recommendation, repository impact and sources. An incomplete brief makes the review unavailable.

## Verification

The [review tests](tests/review/) cover upgrade evidence and incomplete briefs. The [workflow test](../../.github/tests/workflows/review-code.test.js) checks that the collector receives each dependency’s metadata. [Run locally](../../docs/SETUP.md#-local-development)
