# 🤖 RoboCop

RoboCop reviews security evidence on pull requests and maintains GitHub issues for open security alerts. Infrastructure runs the scanners. His [cyborg officer persona](prompts/persona.md) pairs precise directives with concern for the people at risk. Alert grouping permits only indices.

## Security review

The [review workflow](../../.github/workflows/review-security.yml) collects [scan results](review/scripts/get-security-evidence.js) for the current head. The [Codex instructions](review/prompts/review.md) guide the assessment. The [CodeQL evaluator](review/scripts/evaluate-codeql-results.js) checks analyzer coverage and any required default-branch baseline. The [reviewer](review/scripts/reviewer.js) blocks approval when it cannot verify coverage.

## Alert triage

The source repository [controls alert triage](../../docs/SETUP.md#agent-switches) independently of PR reviews. The [triage workflow](../../.github/workflows/triage-security.yml) processes one CodeQL, vulnerability or malware feed. The [gh-aw workflow](../shared/triage/agent-triage.md) uses the [triage prompts](triage/prompts/) to group anonymous indices by common cause, component and location. The publisher fetches the original inventory again. [Grouping rules](triage/scripts/alert-groups.js) require every index exactly once before restoring verified alert links. [Ticket synchronization](triage/scripts/sync-security-alerts.js) updates matching issues and closes resolved or superseded ones. [Sister matching](triage/scripts/link-security-sisters.js) checks the source evidence across repositories.

RoboCop maintains its own planning fields. [Clerk Kent](../clerk-kent/README.md) can link these tickets to other work.

## Verification

Use the [review tests](tests/review/) for approval decisions and the [triage tests](tests/triage/) for ticket updates and links. [Run locally](../../docs/SETUP.md#-local-development) · [Recover a partial update](../../docs/MAINTENANCE.md#alert-tickets-and-recovery)
