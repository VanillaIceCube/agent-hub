---
name: work-judeverse-issues
description: Start or resume implementation of one or more JudeVerse GitHub issues in an isolated numbered workspace. Use for local implementation, design approval, and preview before the owner inspects the files.
---

# Work JudeVerse issues

Read the named issues, acceptance criteria, dependencies, and linked work using [manage-judeverse-issues](../manage-judeverse-issues/SKILL.md). Resolve each issue to a repo and number. If the user asks to start without identifying any tickets, ask which to work on. Keep an explicitly requested list together and handle prerequisites first.

## Select a workspace

1. Locate the user's GitHub folder. Use only numbered siblings starting at `JudeVerse-02`. Never use the unnumbered `JudeVerse` checkout for issue implementation, even as a fallback. On a follow-up, resume this task's existing slot and branches so the owner's edits and preview survive.
2. Inspect slots in numeric order. Check every existing checkout for staged, unstaged, and untracked files, unmerged work, in-flight Git operations, and locally ahead or divergent branches. Check for an active chat, preview, or worktree using the slot when that information is available. A clean feature branch can still be under review. Reuse a previously used slot only when its work is accounted for and it is idle. Skip an uncertain slot without stashing, resetting, or switching anyone else's branch.
3. Claim the first available slot before changing any checkout. Use an exclusive-create marker such as `.judeverse-work.json` in the slot root, outside the repositories, recording the chat and repo-qualified issues. Recheck occupancy after claiming. If another task claimed it first, continue to the next number. If a numbered slot does not exist, create it exclusively and clone each repository listed in [manage-judeverse-issues](../manage-judeverse-issues/SKILL.md) from its verified GitHub remote. When reusing a claimed slot that predates an application, clone the missing repository only if its destination is absent. Leave partial or unrelated directories intact.
4. In the claimed slot, verify each remote against the roster in [manage-judeverse-issues](../manage-judeverse-issues/SKILL.md). Fetch `origin/main` in every checkout and check that each local `main` can fast-forward before switching. Fast-forward each checkout with `--ff-only` and verify each local `main` matches its fetched tip. Resolve a failed sync before starting implementation. Branch from the refreshed main in each repo the tickets require you to edit. Use the issue number and a short description. Tell the user the slot and branches.

Once you claim or resume the numbered workspace, rename the current chat with `set_thread_title`. Use the repo's display name, the issue number, the actual workspace folder name, and a brief description in sentence case. Follow this format exactly: `Agent Hub #38 - JudeVerse-02 - Add shared agent skills`. For multiple assigned tickets, list each repo and issue number before the first separator, joined by commas.

## Implement and show the work

- When implementation starts, move each ticket being worked to **In progress** in its native status and on the JudeVerse project. Use [manage-judeverse-issues](../manage-judeverse-issues/SKILL.md) to link existing sister tickets in both directions and verify their Development branches. For a local-only branch, record its repo and name on the ticket and complete the native link on its first authorized push.
- Read the applicable `AGENTS.md` in each checkout you touch. Inspect the corresponding template, app, or infrastructure code to understand ownership, existing behavior, and intentional differences. Implement the requested scope in its owning repo(s). Record opportunities for wider adoption for the parity decision.
- When a frontend change needs a design decision, delegate [create-ui-mockups](../create-ui-mockups/SKILL.md) to a subagent inheriting the parent chat's model, reasoning settings, and relevant context. For distinct pages or components, split the mockups across subagents and give them the same product conventions and sample data. Return the drafts to the parent chat; wait for the owner's design choice before implementing the affected UI. An already approved design or a fix with an unambiguous visual result can go straight to implementation.
- Follow the repo's human-first engineering guidance. Reuse the established implementation, verify the normal entry point and relevant failure cases, and keep the diff focused. Report the checks actually run.
- For frontend changes, or backend behavior visible through the app, use [preview-live-ui](../preview-live-ui/SKILL.md) on the changed flow. Preview work may be delegated. Return the working URL to the parent chat, identify the route and sample state, and keep the preview available for inspection. For a backend-only change with no UI, show an observable API or test result.
- When a ticket's implementation is complete and ready for owner inspection, move it to **In review** on the issue and project, even before the first PR. Verify the lane and sister links. Hand back the numbered folder's absolute path, branches, preview links, and files worth inspecting. Leave the changes uncommitted. Keep the slot claimed during inspection. If the owner requests implementation changes, move the affected ticket back to **In progress**, revise it in the same slot, and return it to **In review** when ready.

Commit only when the owner explicitly asks, after checking that the staged diff contains the approved files.

Check the active session's system-provided agent identity before adding Codex attribution. In commit and squash commit messages you write, add `Co-authored-by: Codex <codex@openai.com>` exactly once, and only if that identity confirms you are OpenAI Codex and you helped make the changes. Put the trailer in the final block after a blank line and preserve other trailers.

After that commit, ask whether to run [parity-judeverse-issues](../parity-judeverse-issues/SKILL.md). An approved design, a positive reaction to a preview, or a commit request alone does not authorize a rollout or push. Release the slot claim when the owner is finished with the workspace and its previews.
