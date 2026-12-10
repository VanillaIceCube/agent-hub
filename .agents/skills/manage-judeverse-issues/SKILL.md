---
name: manage-judeverse-issues
description: Create, update, link, or consolidate named GitHub tickets in JudeVerse. Use for individual tickets and coordinated changes spanning several repositories.
---

# Manage JudeVerse issues

Use `gh` and `gh api`. JudeVerse covers `VanillaIceCube/agent-hub`, `fullstack-template`, `infrastructure`, `macromapper`, `mera-mera-no-mi-chest`, and `notoli` under the same owner. Identify the owning repo from the request or checkout. Read its ticket guide for repo-specific acceptance and release requirements. [Agent Hub ticket guide](../../../docs/TICKETS.md)

1. **Read the ticket.** Inspect its description, comments, labels, fields, lane, and links before editing. When creating one, search open and closed issues for duplicates and sister-repo work. Describe the outcome, scope, and how someone can verify it. Preserve owner decisions and existing automation routing.
2. **Check planning fields.** Resolve the repo's live issue types, field IDs, and allowed values. Set assignee, Type, Priority, Domain, and Size. Assign ordinary work to `VanillaIceCube`. Use P2 for ordinary priority and estimate the whole change. Preserve valid existing classifications unless asked to reassess them. Leave automation labels and milestones alone unless the task calls for a change.
3. **Check the board.** Resolve the shared [JudeVerse Project #14](https://github.com/users/VanillaIceCube/projects/14). Compare the issue's native status with its item status on that project. On creation or repair, add a missing issue once and verify both statuses. New tickets start in Backlog. The owner chooses Todo. Preserve an existing owner's lane decision and flag conflicting statuses when the intended lane is unclear.
4. **Check relationships.** Use native parent, sub-issue, related, and blocked-by links when the scope or dependencies support them. Link sister issues for the same change in each participating repo. Preserve exact security-alert URLs and verify native tracking where available. When consolidating duplicates, carry unique acceptance criteria into the survivor and close the superseded ticket with `gh issue close --duplicate-of`.
5. **Check Development.** Identify the published working branch and implementing PR in each participating repo. Link the branch under Development when supported and verify it through `linkedBranches`. If only a branch URL can be recorded, label it as such. Reference sister PRs by repo and number or URL in each PR's description when coordinating them. Use `Refs owner/repo#123` for partial adoption. Use a closing link only when that merge satisfies the ticket's completion criteria, including any required production verification.
6. **Read back the result.** Verify the saved issue fields, board membership and lane, relationships, and Development links that apply. Return the ticket URL and identify any missing evidence or link GitHub could not save.

For example, when a shared metrics feature has a Notoli adoption ticket, keep its own app acceptance criteria on the child, link it to the template parent, and reference the template and app PRs from each other.
