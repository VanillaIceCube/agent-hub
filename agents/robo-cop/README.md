# 🤖 RoboCop

RoboCop reviews security evidence on pull requests and maintains GitHub issues for open security alerts. Both tasks use [RoboCop’s identity and voice](system.md). Infrastructure runs the scanners.

## Security review

Report **CodeQL**, **Secret Scan**, **Vulnerability** and **Malware** separately. Then assess **Trust Boundaries**, **Access Control** and **Data Protection**. A confirmed defect can block approval even when every scanner passes.

The [review workflow](../../.github/workflows/review-security.yml) collects [scan results](../shared/review/scripts/get-security-evidence.js) for the current head. The [review instructions](review/prompts/prompt.md) guide the assessment. The [CodeQL evaluator](../shared/review/scripts/evaluate-codeql-results.js) checks analyzer coverage and any required default-branch baseline. The [shared publisher](../../.github/actions/publish-ai-review/) blocks approval when it cannot verify coverage.

## Alert triage

The source repository [controls alert triage](../../docs/SETUP.md#agent-switches) independently of PR reviews. The [triage workflow](../../.github/workflows/triage-security.yml) processes one CodeQL, vulnerability or malware feed. The [triage instructions](triage/prompts/prompt.md) group alerts by fix and keep the agent’s voice in the summary field. [Ticket synchronization](triage/scripts/sync-security-alerts.js) updates matching issues and closes resolved or superseded ones. [Sister matching](triage/scripts/link-security-sisters.js) checks the source evidence across repositories.

RoboCop maintains its own planning fields. [Clerk Kent](../clerk-kent/README.md) can link these tickets to other work.

## Verification

Use the [review tests](tests/review/) for approval decisions and the [triage tests](tests/triage/) for ticket updates and links. [Run locally](../../docs/SETUP.md#-local-development) · [Recover a partial update](../../docs/MAINTENANCE.md#alert-tickets-and-recovery)
