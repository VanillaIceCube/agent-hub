# Changelog

All notable changes to this project are documented in this file.

## 2026-11-28

### Added

- Add an architecture guide and document JudeVerse ownership, human-first engineering, cross-repository parity, ticket tracking, and verification.
- Document how to keep tickets current through decisions and implementation pivots, and what evidence closes them after a merge to `main`.
- Add a [GitHub setup guide](.github/_README.md) for contributors and repositories that call AgentHub.

### Changed

- Run shared Infrastructure workflows from `main` and document this convention for security reviews.
- Align the root README with the other JudeVerse repositories and move reviewer setup, preview instructions, and local checks into the [workflow guide](.github/workflows/README.md).

## 2026-11-27

### Added

- Introduce reusable pull request reviewers for code, build results, and security findings.
- Add security alert triage that reconciles findings with GitHub issues and supports preview runs.
- Configure independent CI checks, scheduled alert workflows, and Dependabot policy for AgentHub.
