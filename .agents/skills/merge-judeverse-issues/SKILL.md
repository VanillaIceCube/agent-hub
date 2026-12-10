---
name: merge-judeverse-issues
description: Commit pending JudeVerse issue work, order PR review and merge waves by cross-repo dependencies, merge into main, reconcile the tickets, and release the numbered workspace.
---

# Merge JudeVerse issues

Check the active session's system-provided agent identity before adding Codex attribution. In commit and squash commit messages you write, add `Co-authored-by: Codex <codex@openai.com>` exactly once, and only if that identity confirms you are OpenAI Codex and you helped make the changes. Put the trailer in the final block after a blank line and preserve other trailers. Apply this to initial commits and approved review fixes.

## Plan the waves before pushing

1. Start by committing the requested work across repos. The owner's invocation authorizes these commits, including parity changes and pending review fixes for the named tickets. Identify the workspace, issue branches and existing PRs. Inspect staged, unstaged and untracked changes across all repos listed in [manage-judeverse-issues](../manage-judeverse-issues/SKILL.md). In each affected repo, verify the diff and commit only the ticket's changes on its feature branch. Preserve unrelated edits and staged work. Reuse existing commits when there is nothing new to commit. Finish the batch of local commits before the first push.
2. Fetch current remote `main` for the affected repos. Read the ticket dependencies and compare each branch's diff with its base. Trace what its CI, reviewers, release checks and code consume from other repos. Check Infrastructure's workflows, validators and release files, Agent Hub's reviewers and actions, and any shared app contracts. Check both directions between Infrastructure and Agent Hub.
3. For each consumer, ask whether it can pass meaningful review and CI and merge safely against the other repos' current `main` branches. If it needs a pending change, record the provider PR as a prerequisite and name the specific change. An existing `@main` reference alone creates no ordering requirement. Share the proposed waves and reasons with the owner before publishing.
4. Group all ready PRs in the earliest possible wave. Either shared repo can go first if the other needs its change. If both are independent and the apps need both, merge the two together before the apps. If all affected repositories are independent, use one wave. An app with no prerequisites can join the first wave. If dependencies form a cycle, identify a backward-compatible first change and get the owner's decision on splitting the affected work. Continue independent work.

## Publish and review the current wave

1. Push only the ready branches and open or update their ready-for-review PRs targeting `main` together. Hold dependent branches locally until their prerequisites land on remote `main`. Reuse existing PRs and defer dependent PRs already open. Record each PR URL and head SHA. Link tickets, published Development branches and sister PRs as they become available, updating earlier PRs with reciprocal links. Use non-closing references for tickets with outstanding work, acceptance or production verification.
2. Monitor the current wave. For each PR, identify the checks and reviewers its caller expects. Wait for CI and each applicable reviewer on the current head, including requested human reviews. For previously opened consumers, obtain fresh results for affected checks and reviews and verify they used the required upstream changes, even if the consumer head is unchanged. A rerun can reuse an older workflow revision. Read workflow summaries when a reviewer runs in preview mode. A quiet thread, missing verdict, or cancelled job is insufficient. Investigate missing or failed runs, retry transient failures when safe, and surface a blocker if an expected result cannot be obtained.

## Triage and iterate

- Read reviews, inline threads, PR comments and failed checks across the wave before proposing edits. For negligible findings, reply with the concrete reason and resolve the thread where supported. For a repeat, link the earlier disposition and check that the evidence still holds on this head. Reopen the decision if the facts changed.
- Present actionable findings together in a table with the repo/PR, linked finding, impact, and proposed fix. Wait for the owner's choice. Implement and test only the approved fixes in the same slot. Leave them uncommitted and give the owner paths and diffs to inspect.
- After the owner approves the inspected fixes, commit them and reassess dependencies before publishing the updated heads together in the current wave. Reuse the PRs. Recheck the wave, including prior dispositions on unchanged heads. Start a fresh review for every changed head. On resumption, verify remote branches, merged prerequisites, PR heads, runs and decisions before continuing.

## Merge the wave and repeat

1. When the current wave has no outstanding actions, recheck each head, prerequisites, mergeability, review threads and CI immediately before merging. Bind each merge to the reviewed SHA (`gh pr merge --match-head-commit`). If a head or effective diff changes, review it again. Prefer the ordinary merge. Use the existing PR-only override only if every remaining block, including any aggregate CI failure, is attributable solely to a documented reviewer finding already dismissed in this process. Verify the independent checks passed. A missing review, broken check, conflict or new finding needs its own resolution.
2. Verify each merged change on its remote `main` and record the merge revision. After partial success, keep consumers waiting on any unmet prerequisite. Reassess remaining dependencies against the updated branches, run affected consumer checks and repeat publication, review and merge for the next ready wave. For example, when app release checks require a new Infrastructure worker, verify the worker on Infrastructure's remote `main` and run each app's remote parity check before opening those app PRs.

## Hand off after all waves

1. Once all PRs have landed, run [the issue audit](../audit-judeverse-issues/SKILL.md) scoped to these tickets. Reconcile fields, project membership, sister issues, dependencies, Development and sister PR links. Record merge evidence. Keep tickets awaiting production open in **In review** and identify their required targets. Close completed main-only tickets as **Done**. Keep any partially delivered ticket open. Verify native and board states.
2. Hand back the merged PRs and tickets still awaiting [deployment](../deploy-judeverse-issues/SKILL.md). Close out only this task's numbered workspace. Verify ownership of the claim and check every checkout for uncommitted or unpublished work. If any remains, keep the claim and identify it for the owner. Otherwise stop this task's previews, return the checkouts to main, fast-forward them, and release the claim last. Preserve the folder and branches.
