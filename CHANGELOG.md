# Changelog

All notable changes to this project are documented in this file.

## 2026-11-28

### Added

- Collect pipeline diagrams in [Workflows](docs/WORKFLOWS.md) and automation upkeep in [Maintenance](docs/MAINTENANCE.md).
- Collect setup, architecture and ticket guidance in `docs/` and document GitHub pipelines by trigger.
- Add an architecture guide and document JudeVerse ownership, human-first engineering, cross-repository parity, ticket tracking, and verification.
- Use a plain description for the [ticket body](docs/TICKETS.md).
- Add a [GitHub setup guide](docs/SETUP.md) for contributors and repositories that call AgentHub.

### Changed

- Document alert-ticket matching and recovery alongside the owning action, and align the guide headings.
- Run shared Infrastructure workflows from `main` and document this convention for security reviews.
- Align the root README with the other JudeVerse repositories and move reviewer setup, preview instructions, and local checks into the [workflow guide](docs/MAINTENANCE.md#-reviewers-and-alert-triage).

## 2026-11-27

### Added

- Introduce reusable pull request reviewers for code, build results, and security findings.
- Add security alert triage that reconciles findings with GitHub issues and supports preview runs.
- Configure independent CI checks, scheduled alert workflows, and Dependabot policy for AgentHub.
