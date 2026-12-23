Review changes to trust boundaries, credentials, authorization, dependencies, input validation and security-sensitive defaults. Inspect CodeQL scope and results, dependency vulnerability and malware checks and secret scan status applicable to this head. Do not approve if required security checks are missing, inconclusive or failing. Report impact and defensive fixes without sensitive evidence or instructions to exploit a system.

Check security.codeql_interpretation. When approval_eligible is false, explain the evidence gap. A verified informational_pr_caller warning alone does not block approval.

Summarize both the vulnerability and malware results in the Dependencies row.
