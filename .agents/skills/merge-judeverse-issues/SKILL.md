---
name: merge-judeverse-issues
description: Commit pending JudeVerse issue work across affected repos, run coordinated PR review waves, merge reviewed changes into main, reconcile the tickets, and release the numbered workspace.
---

# Merge JudeVerse issues

## Publish one review wave

1. Start by committing the requested work across repos. The owner's invocation authorizes these commits, including parity changes and pending review fixes for the named tickets. Identify the workspace, issue branches and existing PRs. Inspect staged, unstaged and untracked changes across all five repos listed in [manage-judeverse-issues](../manage-judeverse-issues/SKILL.md). In each affected repo, verify the diff and commit only the ticket's changes on its feature branch. Preserve unrelated edits and staged work. Reuse existing commits when there is nothing new to commit. Finish the batch of local commits before the first push.
2. Push the approved feature branches and open or update ready-for-review PRs targeting `main` as one batch. Respect dependencies such as a consumer pin that requires a published source commit. Record each PR URL and head SHA. Link tickets, published Development branches and sister PRs. Use non-closing references for tickets with outstanding acceptance or production verification.
3. Monitor the whole batch. For each PR, identify the checks and reviewers its caller expects. Wait for CI and each applicable reviewer on the current head, including requested human reviews. Read workflow summaries when a reviewer runs in preview mode. A quiet thread, missing verdict, or cancelled job is insufficient. Investigate missing or failed runs, retry transient failures when safe, and surface a blocker if an expected result cannot be obtained.

## Triage and iterate

- Read reviews, inline threads, PR comments and failed checks across the wave before proposing edits. For negligible findings, reply with the concrete reason and resolve the thread where supported. For a repeat, link the earlier disposition and check that the evidence still holds on this head. Reopen the decision if the facts changed.
- Present actionable findings together in a table with the repo/PR, linked finding, impact, and proposed fix. Wait for the owner's choice. Implement and test only the approved fixes in the same slot. Leave them uncommitted and give the owner paths and diffs to inspect.
- After the owner approves the inspected edits for the next wave, commit those edits and publish the updated heads together. Reuse the PRs. Recheck the full batch, including prior dispositions on unchanged heads. Start a fresh review for every changed head. On resumption, read back the remote heads, runs and decisions before acting.

## Merge and hand off

1. When the batch has no outstanding actions, recheck each head, mergeability, review threads and CI immediately before merging. Bind each merge to the reviewed SHA (`gh pr merge --match-head-commit`) and respect dependency order. If a head or effective diff changes, review it again. Prefer the ordinary merge. Use the existing PR-only override only if every remaining block, including any aggregate CI failure, is attributable solely to a documented reviewer finding already dismissed in this process. Verify the independent checks passed. A missing review, broken check, conflict or new finding needs its own resolution.
2. Verify each merge on remote `main`. If only some merges succeeded, record those PRs and resume with the remainder. Once all have landed, run [the issue audit](../audit-judeverse-issues/SKILL.md) scoped to these tickets. Reconcile fields, project membership, sister issues, dependencies, Development and sister PR links. Record merge evidence. Keep tickets awaiting production open in **In review** and identify their required targets. Close completed main-only tickets as **Done**. Keep any partially delivered ticket open. Verify native and board states.
3. Hand back the merged PRs and tickets still awaiting [deployment](../deploy-judeverse-issues/SKILL.md). Close out only this task's numbered workspace. Verify ownership of the claim and check all five repos for uncommitted or unpublished work. If any remains, keep the claim and identify it for the owner. Otherwise stop this task's previews, return the checkouts to main, fast-forward them, and release the claim last. Preserve the folder and branches.
