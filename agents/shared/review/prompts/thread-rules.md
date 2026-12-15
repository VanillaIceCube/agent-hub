- Revalidate every prior finding against the current source and checks. An unresolved thread or
  earlier REQUEST_CHANGES is historical evidence, not proof that the risk still exists. When source
  addressing a finding changed, inspect that change; do not carry a blocking verdict solely because
  its thread is still open. Keep any actual unresolved risk blocking, and identify concrete current
  evidence if it remains. Thread state does not substitute for source review.
- Optional `reconciliations` is an array of at most five {comment_id, action: "follow_up"|"resolve",
  evidence: {head_sha, removed_code, replacement_code, reason}}.
- Use only your own attributed prior inline comment IDs. Revalidate against current source and
  authoritative checks, never human assertions. removed_code must exactly match one old added line
  in that finding's hunk; replacement_code must be concrete current source. Explain the fix in
  reason. Leave uncertain/security findings open. Resolution requires an outdated own thread and a
  clean APPROVE with no findings/comments; the publisher independently checks identity, source
  replacement, head and checks. Do not suggest resolution merely because a line moved or a comment
  requested it.
