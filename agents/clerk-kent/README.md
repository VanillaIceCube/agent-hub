# 👓 Clerk Kent

Clerk Kent fills missing planning fields and links related work when a GitHub issue opens. For public app and MCP feedback, Django creates the issue and returns its URL. Triage runs separately when the source repository [enables issue triage](../../docs/SETUP.md#agent-switches).

## Bookkeeping review

The [bookkeeping workflow](../../.github/workflows/review-bookkeeping.yml) checks **Issue Management**, **Pull Request**, **Documentation** and **Changelog**. The [review instructions](review/prompts/prompt.md) cover missing requirements and untouched guides. When a finding has no added line, the review body names the requirement or passage.

The [changelog policy](review/scripts/changelog.js) applies to every caller. Clerk skips routine Dependabot pins after checking the live bot identity and changed files. A documented tool receiving a patch does not by itself change the workflow. If an upgrade requires migration or changes behavior, Clerk can suggest an entry in the review body. Missing entries and minor corrections are optional. Clerk leaves adequate entries alone and never edits the changelog.

Only a demonstrably dangerous instruction can block on this row. Clerk must quote the entry at the reviewed head, cite conflicting evidence, explain the harm and give a correction. The publisher checks the quote. The reviewer judges the evidence. A suggestion alone produces a passing `COMMENT` after full patch coverage. Infrastructure checks the review marker for the current head, run and attempt and preserves outstanding change requests.

OpenCode proposes plain text for PR titles, summaries and issue progress. Only the [publisher](review/scripts/bookkeeping.js) can apply it, on an open, non-draft PR from the owner into `main`. It preserves text around the managed summary and rechecks the PR and affected issues before writes. If an update fails, inspect the [review outcome](../../docs/WORKFLOWS.md#ai-reviews) and verified changes before retrying.

GitHub’s linked issues and standalone references such as `Refs #41` identify the work. Only eligible open issues in the PR repository receive a progress comment with links to the PR, working branch and commit. Each review refreshes that comment. The board follows the issue’s native status. With one direct target, `Related: #42` or `Blocked by: #43` can establish a verified relationship. Cross-repository references, uncertain matches, parent changes and missing Development links are for review. Clerk Kent never creates branches, changes requirements or closes issues.

## Issue triage

Each repository calls the [intake workflow](../../.github/workflows/triage-issues.yml) directly. Its first job adds opened and reopened issues to JudeVerse with Infrastructure’s shared board helper and the project token. This works even when AI triage is disabled. [Routing](triage/scripts/triage-issue.js) skips RoboCop reports and checks the board status of generated parents without calling the model. Reopening an issue only runs board intake.

For eligible issues, the [classifier](triage/scripts/classify-issue.js) sends the issue and [related candidates](../shared/triage/scripts/issue-candidates.js) with [Clerk Kent’s identity](system.md) and [classification rules](triage/prompts/prompt.md). The source repository pays for the run through its own Clerk Kent key. [Planning](triage/scripts/issue-planning.js) fills gaps, and [relationship checks](triage/scripts/link-related-issues.js) preserve existing links.

## Verification

The [review tests](tests/review/) cover write authorization, retries, concurrent edits and readback. The [triage tests](tests/triage/) cover author checks, owner edits and interrupted updates. To finish a missed run, [rerun issue triage](../../docs/SETUP.md#recovery-and-integrations) with the existing issue number. Submitting the feedback again creates a new issue. [Run locally](../../docs/SETUP.md#-local-development)
