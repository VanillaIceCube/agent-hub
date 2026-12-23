# 🧙 Working in AgentHub

## 🧭 Scope and ownership

Mera Mera no Mi Chest, Notoli, and MacroMapper are JudeVerse applications built on FullStackTemplate. Notoli owns boards, lists, and collaboration. MacroMapper owns food, meal estimates, and the nutrition diary. Each app owns its product data, credentials, authorization, and app-specific MCP tools.

- **FullStackTemplate** owns the reusable React/Django foundation and the canonical Python MCP framework.
- **Infrastructure** owns shared hosting, ingress, release tooling, CI gates, scanners and JudeVerse project membership.
- **AgentHub** (`agent-hub`) owns the AI reviewers, prompts, review actions, issue classification and security alert triage.

This repository defines how reviewers gather evidence and publish verdicts, how RoboCop handles alerts, and how Clerk Kent triages new issues. Each caller controls its triggers, credentials, and merge policy.

## 🤝 Working agreements

### Human-first engineering

Write code that a human maintainer can read, debug, and own. A reviewer should be able to follow a request from its entry point to its result and understand what happens on failure.

- Use the framework’s familiar patterns, descriptive names, and explicit control flow. Give a complicated condition a name or break it into steps when that makes the decision easier to follow.
- Keep a behavior near the code that uses it. Add a helper, class, file, or dependency when it solves a concrete problem in this change. A single-use wrapper that only forwards arguments makes the reader follow an extra call.
- Write comments for decisions the code cannot explain, such as why an operation must happen before a transaction commits. Remove narration that repeats what the next line does.

### Simplify the change

- Solve the requested problem at its source. Build for the inputs and callers the project supports today. Leave speculative options, extension points, and unrelated cleanup out of the diff.
- When you change a path, interface, or configuration, update its callers, tests, and documentation together. Let outdated callers fail clearly. Do not keep old entry points, aliases, or fallback behavior to make them work.
- Keep one implementation of each business rule. Before consolidating paths, trace their callers, permissions, side effects, and failure behavior. Preserve meaningful differences between the sister apps.
- Trace environment variables from their documented inputs through workflows and actions to the code that reads them. Define the default where the decision is made and pass overrides through callers. Verify behavior with the variable unset and with an explicit value.
- Remove dead code, unused imports, stale configuration, and obsolete fallbacks that the change exposes. Check references, including registrations and configuration-driven callers, before deleting. Flag uncertain deletions for human review.
- Validate inputs where they enter the system. Handle failures where recovery is possible and make unexpected failures visible. Preserve authorization, data integrity, concurrency controls, and error details callers rely on.

### Cross-repository parity

- Compare the proposed change with the corresponding implementation or convention in JudeVerse. Use [FullStackTemplate](https://github.com/VanillaIceCube/fullstack-template) for shared app foundations, [Infrastructure](https://github.com/VanillaIceCube/infrastructure) for CI and releases, and [AgentHub](https://github.com/VanillaIceCube/agent-hub) for reviewers and triage. Compare implementations in [Notoli](https://github.com/VanillaIceCube/notoli), [MacroMapper](https://github.com/VanillaIceCube/macromapper), and [Mera Mera no Mi Chest](https://github.com/VanillaIceCube/mera-mera-no-mi-chest) when they share the behavior.
- **Flag a core change** when it alters a shared contract, default, or convention. Tell the owner what is changing, which repo owns it, and which repos need the same update for parity. Call out any intentional exception and its reason. Keep the current task within its agreed scope and wait for explicit direction before opening rollout tickets or changing other repositories.

### Library Documentation

Use Context7 when working with unfamiliar, version-sensitive, or recently updated libraries and APIs.

- Check the project's installed dependency version first.
- Consult the official documentation for that version if Context7 is unavailable or its results do not cover the installed version.
- Prefer native library capabilities over custom implementations.
- Avoid deprecated APIs and unnecessary compatibility wrappers.
- Do not upgrade dependencies solely to match documentation examples.
- Keep Context7 queries focused on public APIs. Exclude secrets and proprietary code.

### Review and verification

- Test observable behavior with realistic inputs and focused assertions. Mock external boundaries where needed. Preserve meaningful coverage when simplifying tests.
- Read the final diff as the next maintainer. Trace the normal path and a failure path. Look for duplicated rules, unnecessary branches, and layers you can remove while preserving behavior.
- Follow the boundaries in [ARCHITECTURE.md](docs/ARCHITECTURE.md). When a requested change moves ownership, changes which components depend on each other, or alters a documented flow, identify affected consumers and update the architecture and implementation in the same PR. Surface consequential design decisions for owner review.
- Before editing docs, check what the repository already covers. Update the owning guide when a change makes it inaccurate or when readers need new information to understand or act on the change. Link to existing guidance where it covers the detail. Cut filler and repetition.
- For changes affecting users, contributors, or operators, update [CHANGELOG.md](CHANGELOG.md) in the same PR and describe the effect on the reader. Use the existing date or add one newest-first, with nonempty Added, Fixed, Changed, and Removed groups in that order.

### Commit attribution

Check the active session's system-provided agent identity before adding Codex attribution. In commit and squash commit messages you write, add `Co-authored-by: Codex <codex@openai.com>` exactly once, and only if that identity confirms you are OpenAI Codex and you helped make the changes. Put the trailer in the final block after a blank line and preserve other trailers.

## 📌 Repository constraints

- Keep the workflow implementation at the workspace root and the pull request Git objects in a bare repository under `subject/`. Resolve permissions and reviewer identity in the called workflow.
- Keep each persona’s credentials, budget, and historical review marker separate. Preserve independent CI and Dependabot gates on the exact pull request head.
- Call shared Infrastructure and AgentHub workflows on `main`. Pin third-party actions and workflows to reviewed commit SHAs.

## 📁 Where to work

- Give each agent a short `agents/<name>/README.md` for maintainers. Explain its decisions and link its workflows, prompts and tests. Link the guide from the [agent roster](docs/AGENT_ROSTER.md).
- Use `review/` for pull requests and `triage/` for issues and security alerts. Keep one `system.md` at each agent’s root for identity, voice and standing rules. Each responsibility owns its task in `prompts/prompt.md` and JavaScript in `scripts/`. Give each script a matching `agents/<name>/tests/<responsibility>/<script>.test.js`. Keep reusable fixtures in `agents/<name>/tests/fixtures/`.
- Follow the same layout in [shared agent code](agents/shared/README.md). Use `review/` for common review logic, `triage/` for issue operations and `core/` for code both use. Add `prompts/` only when the domain has shared Markdown. Keep decisions local to each agent. For example, only RoboCop can raise the priority of an urgent alert.
- Put model-callable tools in `agents/shared/core/tools/`, grouped by capability. Put helpers invoked by application code in `scripts/`. Give each tool module a matching test in `agents/shared/tests/core/`. Each task registers the tools it can use and supplies its own evidence and permissions.
- Share the offline OpenCode runner in core. Each task supplies its own tools, prompt and output contract. Keep proposed code in the offline container and verify patch coverage against the original Git objects. The repository root owns the Node.js package and lockfile for agents and GitHub actions.
- Keep triggers, permissions, credentials and job order in workflows. Give each reusable operation an action with its private helpers. Reserve `.github/scripts/` for shared utilities and standalone commands. The hidden `.agents/` directory holds Codex skills.
- Pair each GitHub script, action and workflow with a matching `<name>.test.js` in `.github/tests/scripts/`, `actions/` or `workflows/`. Keep `fixtures/` alongside those groups.
- An agent can import its own modules and `agents/shared/`. Keep shared code independent of individual agents and GitHub Actions. Infrastructure owns the project board, required checks, merge gates and releases.
- Find triggers and schedules in the [workflow guide](docs/WORKFLOWS.md) and caller requirements in the [maintenance guide](docs/MAINTENANCE.md#-reviewers-and-alert-triage).
- Changing evidence collection, a model request, or publication? Read the [action contracts](docs/MAINTENANCE.md#reviewer-actions).
- Changing credentials or CI? Read the [GitHub setup guide](docs/SETUP.md).

## 🎟️ Ticket workflow

Use the existing ticket when it covers the task. Keep its description, fields, and links current as decisions are made or the implementation changes. Follow the [ticket guide](docs/TICKETS.md) for status changes and closure.

## 🧪 Verification

- Run `npm ci --ignore-scripts --no-audit --no-fund` and `npm test` on Node.js 24 for action or workflow changes. Run workflow lint for YAML changes.
- When migrating a reviewer, verify the checks and native verdicts on the same PR head. Pilot one authorized caller at a time and verify rollback before wider adoption. [Reviewer rollout](docs/MAINTENANCE.md#reviewer-rollout)
- Use Playwright MCP for browser verification in a locally running consumer app when a change affects its browser behavior. [Playwright MCP setup](docs/SETUP.md#playwright-mcp)
