---
name: audit-judeverse-issues
description: Audit the JudeVerse GitHub issue backlog and shared project for missing fields, lane mismatches, stale tickets, and missing issue, branch, or sister-PR links. Use for a repo-wide or board-wide review and any requested repairs.
---

# Audit JudeVerse issues

Read [manage-judeverse-issues](../manage-judeverse-issues/SKILL.md) first. It defines the repositories, field values to look up, board, owner preferences, and evidence needed to change a ticket.

1. **Inventory both sides.** Default to open issues across the repositories listed in [manage-judeverse-issues](../manage-judeverse-issues/SKILL.md). Honor a narrower repo, date, or state requested by the user. Enumerate issues from each repository and items from the shared project independently, paginating both and joining by issue node ID. A ticket missing from the board must still appear in the audit. Distinguish archived items, drafts, PRs, and closed historical tickets when reconciling totals.
2. **Apply the single-ticket checks.** Check every in-scope issue's fields, native status, project membership and lane, relationships, and Development links. Search relevant closed issues, branches, and open or merged PRs for evidence. A backlog idea can legitimately have no branch. For shared work, look in every participating repo for missing counterpart links or unfinished adoption.
3. **Check completion against the ticket.** Compare acceptance criteria with what reached the default branch and, where required, production. A merged PR can deliver only part of a ticket. Distinguish a PR waiting for review from merged work waiting for verification. Record the specific remaining criterion and evidence.
4. **Match the requested action.** For a breakdown or findings-only review, report discrepancies. When asked to fix fields or links, apply the supported repairs using the single-ticket skill. Treat lane moves, closures, and duplicate consolidation according to the scope requested. Preserve the owner's control of Todo. Recheck a ticket before changing it if its state has moved since the inventory.
5. **Reconcile and report.** Read back each change, then recount the in-scope issues by repo and lane. Separate verified repairs from unresolved findings, link the affected tickets, and identify any repo or page the audit could not read. Repeating the audit should leave already-correct tickets alone.

Example request: “Audit all open JudeVerse tickets. Fix missing fields and Development links, and report lane mismatches.” This authorizes field and link repairs. Report any proposed lane changes for the owner.
