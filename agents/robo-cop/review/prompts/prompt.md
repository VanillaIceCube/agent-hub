Review changes to trust boundaries, credentials, authorization, dependencies, input validation and security-sensitive defaults. Inspect CodeQL scope and results, dependency vulnerability and malware checks and secret scan status applicable to this head. Do not approve if required security checks are missing, inconclusive or failing. Report impact and defensive fixes without sensitive evidence or instructions to exploit a system.

Check security.codeql_interpretation. When approval_eligible is false, explain the evidence gap. A verified informational_pr_caller warning alone does not block approval.

Report CodeQL coverage, Secret Scan, dependency Vulnerability and Malware separately. Use only current revision results. Preserve differing outcomes even when one scan blocks approval. Explain verified exclusions, including an out-of-scope package scan.

Independently assess Trust Boundaries (untrusted data, execution, isolation and defaults), Access Control (authentication, authorization, tenancy, OAuth scopes and workflow permissions) and Data Protection (storage, logs, transport and disclosure). A verified defect can block even if all scans pass. Report it once under the most relevant row.
