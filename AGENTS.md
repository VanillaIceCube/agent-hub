# Working in AgentHub

## Scope and ownership

Notoli and MacroMapper are sister apps in JudeVerse. Both are implementations of FullStackTemplate. Notoli owns boards, lists, and collaboration. MacroMapper owns food, meal estimates, and the nutrition diary. Each app owns its product data, credentials, authorization, and app-specific MCP tools.

- **FullStackTemplate** owns the reusable React/Django foundation and the canonical Python MCP framework.
- **Infrastructure** owns shared hosting, ingress, release tooling, CI gates, and scanners.
- **AgentHub** (`agent-hub`) owns shared AI reviewers, prompts, review actions, and security alert triage.

In this repository, change how reviewers gather evidence, reach a verdict, publish it, or reconcile alerts. Each caller controls its triggers, credentials, and merge policy.

## Working agreements

### Human-first engineering

Write code that a human maintainer can read, debug, and own. A reviewer should be able to follow a request from its entry point to its result and understand what happens on failure.

- Use the framework’s familiar patterns, descriptive names, and explicit control flow. Give a complicated condition a name or break it into steps when that makes the decision easier to follow.
- Keep a behavior near the code that uses it. Add a helper, class, file, or dependency when it solves a concrete problem in this change. A single-use wrapper that only forwards arguments makes the reader follow an extra call.
- Write comments for decisions the code cannot explain, such as why an operation must happen before a transaction commits. Remove narration that repeats what the next line does.

### Simplify the change

- Solve the requested problem at its source. Build for the inputs and callers the project supports today. Leave speculative options, extension points, and unrelated cleanup out of the diff.
- Keep one implementation of each business rule. Before consolidating paths, trace their callers, permissions, side effects, and failure behavior. Preserve meaningful differences between the sister apps.
- Remove dead code, unused imports, stale configuration, and obsolete fallbacks that the change exposes. Check references, including registrations and configuration-driven callers, before deleting. Flag uncertain deletions for human review.
- Validate inputs where they enter the system. Handle failures where recovery is possible and make unexpected failures visible. Preserve authorization, data integrity, concurrency controls, and error details callers rely on.

### Cross-repository parity

- Compare the proposed change with the corresponding implementation or convention in JudeVerse. Use [FullStackTemplate](https://github.com/VanillaIceCube/fullstack-template) for shared app foundations, [Infrastructure](https://github.com/VanillaIceCube/infrastructure) for CI and releases, and [AgentHub](https://github.com/VanillaIceCube/agent-hub) for reviewers and triage. Compare both sister apps, [Notoli](https://github.com/VanillaIceCube/notoli) and [MacroMapper](https://github.com/VanillaIceCube/macromapper), when they implement the same behavior.
- **Flag a core change** when it alters a shared contract, default, or convention. Tell the owner what is changing, which repo owns it, and which repos need the same update for parity. Call out any intentional exception and its reason. Keep the current task within its agreed scope and wait for explicit direction before opening rollout tickets or changing other repositories.

### Review and verification

- Test observable behavior with realistic inputs and focused assertions. Mock external boundaries where needed. Preserve meaningful coverage when simplifying tests.
- Read the final diff as the next maintainer. Trace the normal path and a failure path. Look for duplicated rules, unnecessary branches, and layers you can remove while preserving behavior.
- Follow the boundaries in [ARCHITECTURE.md](ARCHITECTURE.md). When a requested change moves ownership, changes which components depend on each other, or alters a documented flow, identify affected consumers and update the architecture and implementation in the same PR. Surface consequential design decisions for owner review.
- Keep the owning guide current. For changes affecting users, contributors, or operators, update [CHANGELOG.md](CHANGELOG.md) in the same PR and describe the effect on the reader. Use the existing date or add one newest-first, with nonempty Added, Fixed, Changed, and Removed groups in that order.

## Repository constraints

- Keep the workflow implementation at the workspace root and the pull request checkout under `subject/`. Resolve permissions and reviewer identity in the called workflow.
- Keep each persona’s credentials, budget, and historical review marker separate. Preserve independent CI and Dependabot gates on the exact pull request head.
- Call shared Infrastructure and AgentHub workflows on `main`. Pin third-party actions and workflows to reviewed commit SHAs.

## Where to work

- Changing a reviewer, triage schedule, or caller? Read the [workflow guide](.github/workflows/README.md).
- Changing evidence collection, a model request, or publication? Read the [action contracts](.github/actions/README.md).
- Changing credentials or CI? Read the [GitHub setup guide](.github/_README.md).

## Ticket workflow

- Read the [ticket structure](.github/_README.md#ticket-structure), the existing issue, its relationships, and its Development links. Reuse the ticket and working branch when they cover the task. Preserve the owner’s scope.
- Move the issue to **In progress** when implementation starts. Once its branch exists on GitHub, link that branch under **Development** and update the link if work moves. Keep draft work **In progress**.
- Reference the implementing PR and verify **In review** when it is ready. Use `Refs #123` for partial work or when verification will follow the merge. Use `Closes #123` only if the merge to `main` fulfills the last acceptance criterion.
- When a decision is made or implementation pivots, update the ticket then. Record what changed and why. Distinguish proposals from agreed decisions and preserve the reason an earlier approach was superseded.
- Keep the issue body usable as a handoff. Revise the goal, scope, remaining work, acceptance criteria, and verification steps wherever the decision affects them. If only the implementation changes, preserve the agreed outcome. Record blockers and update affected fields, relationships, branch, and PR links. Track each repository’s adoption independently.
- **Done requires `main`.** Verify that the change is present on `main` and the ticket’s full acceptance criteria are met. Record the merged PR or commit and verification evidence on the ticket.

## Verification

- Run `npm ci --prefix .github --ignore-scripts --no-audit --no-fund` and `npm test --prefix .github` on Node.js 24 for action or workflow changes. Run workflow lint for YAML changes.
- When migrating a reviewer, compare previews on the same PR head with publishing disabled. Pilot one authorized caller at a time and verify rollback before wider adoption. [Preview and cutover](.github/workflows/README.md#-preview-and-cutover)
