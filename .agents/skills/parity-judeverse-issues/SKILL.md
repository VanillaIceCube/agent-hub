---
name: parity-judeverse-issues
description: Assess and apply an approved, committed JudeVerse issue change to the shared template and applicable sibling repos. Use when the owner requests parity after reviewing the original implementation.
---

# Parity for JudeVerse issues

Start with the owner's parity request, the repo-qualified issue(s), and the approved source commit or commit range. Reuse the numbered workspace from [work-judeverse-issues](../work-judeverse-issues/SKILL.md). For a separate session, locate the existing work or use that skill's slot-selection rules. Verify that the source commits are present locally and separate their diff from any later edits. A local commit is sufficient.

1. **Decide what is shared.** Read the source diff, tests, and applicable `AGENTS.md` files. Identify the behavior or convention worth adopting, its canonical owner, and which repos actually consume it. Check FullStackTemplate for reusable app behavior, both sister apps for applicable adoption, Infrastructure for shared CI or deployment, and Agent Hub for shared agent workflows. For each affected repo, distinguish an implementation gap from an existing equivalent or an intentional difference. If the change is product-specific, explain why and finish the assessment.
2. **Apply the approved behavior.** Prepare a local branch from current main for each target repo inside the numbered slot. Preserve the source branch and any existing work under inspection. Place the reusable part with its canonical owner, then adapt it to each applicable consumer using that repo's existing interfaces. For example, a shared calendar picker might belong in FullStackTemplate, while Notoli owns task due dates and MacroMapper owns meal dates. Carry over the approved design directly.
3. **Verify each adoption.** Run the relevant checks per repo, including the original failure case where applicable. If a UI change or backend effect can be seen in the app, use [preview-live-ui](../preview-live-ui/SKILL.md) where a comparison helps. Keep applicable previews independently reachable and label each link with the repo and route. For a shared snackbar change, show the same notification scenario in each affected app.
4. **Hand back the local changes.** Summarize the source commit, each repo's disposition, branches, absolute paths, checks, and preview links. Leave parity edits uncommitted for owner inspection. A previous approval to commit the original change applies only to that change. Make requested revisions locally; committing or pushing the parity work is a separate owner instruction.
