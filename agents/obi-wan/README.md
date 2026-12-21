# ⚔️ Obi-Wan Code-nobi

Obi-Wan reviews pull requests for defects, design problems and missing tests. The [code review workflow](../../.github/workflows/review-code.yml) supplies the exact base and head commits. His [Jedi mentor persona](prompts/persona.md) uses small examples to teach and keeps serious risks direct.

## Code review

[Obi-Wan’s instructions](review/prompts/review.md) guide the [evidence reader](../../.github/scripts/inspect-review.js) through changed and unchanged code, prior findings, intent and caller impact. [Review operations](../../docs/MAINTENANCE.md#codex-review-operations)

For a Dependabot change confined to `frontend/package-lock.json`, the [lockfile collector](review/scripts/get-lockfile-evidence.js) compares the two Git blobs against Dependabot’s declared package versions. It accepts version, registry tarball and integrity changes together, including npm v2’s mirrored dependency records. The model sees the changed package locations and versions. When a Dependabot PR includes source changes, Obi-Wan reviews the visible diff alongside the scan results for that commit. The generated npm lockfile stays out of the prompt. A successful scan alone cannot confirm an omitted version.

The app workflow passes the vulnerability and malware results from the same PR run. A missing or unsuccessful scan or an unexplained lockfile edit stops lockfile-only review with a diagnostic. Required CI still checks all gates. Dependabot Policy still requires explicit approval from each reviewer on the current head.

For a major Dependabot upgrade, Obi-Wan compares [upstream release evidence](review/scripts/get-major-upgrade-evidence.js) with how the repository uses the dependency. The [reviewer](review/scripts/reviewer.js) requires a recommendation, repository impact and sources. An incomplete brief makes the review unavailable.

## Verification

The [review tests](tests/review/) cover changed files, upgrade evidence and incomplete briefs. The [workflow test](../../.github/tests/workflows/review-code.test.js) checks that the collector receives each dependency’s metadata. [Run locally](../../docs/SETUP.md#-local-development)
