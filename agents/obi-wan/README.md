# ⚔️ Obi-Wan Code-nobi

Obi-Wan reviews pull requests for defects, design problems and missing tests. The [code review workflow](../../.github/workflows/review-code.yml) supplies the exact base and head commits.

## Code review

[Context](review/scripts/context.js) collects the file map and the current contents of changed text files from Git. The [shared review code](../shared/README.md#pull-requests) adds prior discussion and a numbered diff. The [review prompts](review/prompts/) tell Obi-Wan how to weigh that evidence.

For a major Dependabot upgrade, Obi-Wan compares [upstream release evidence](review/scripts/get-major-upgrade-evidence.js) with how the repository uses the dependency. The [reviewer](review/scripts/reviewer.js) requires a recommendation, repository impact and sources. An incomplete brief makes the review unavailable.

## Verification

The [review tests](tests/review/) cover changed files, upgrade evidence and incomplete briefs. The [workflow test](../../.github/tests/workflows/review-code.test.js) checks that the collector receives each dependency’s metadata. [Run locally](../../docs/SETUP.md#-local-development)
