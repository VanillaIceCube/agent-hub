---
name: Codex review
on:
  stale-check: false
  bots: ["dependabot[bot]"]
  workflow_call:
    inputs:
      role:
        type: string
        required: true
      base:
        type: string
        required: true
      head:
        type: string
        required: true
      implementation:
        type: string
        required: true
    secrets:
      OPENAI_API_KEY:
        required: true
if: >-
  github.repository_owner == 'VanillaIceCube' &&
  ((github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository &&
  vars.AGENT_HUB_REVIEW_PUBLISHING_ENABLED == 'true') ||
  (github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main'))
permissions:
  contents: read
checkout: false
engine:
  id: codex
  version: "0.171.0"
  model: gpt-6-luna
  env:
    CODEX_API_KEY: ${{ secrets.OPENAI_API_KEY }}
    OPENAI_API_KEY: ${{ secrets.OPENAI_API_KEY }}
    OPENAI_PROJECT_ID: ${{ vars.OPENAI_REVIEWERS_PROJECT_ID }}
env:
  GH_AW_OTEL_METRICS: "false"
timeout-minutes: 10
max-turns: 10
observability:
  otlp: false
concurrency:
  job-discriminator: ${{ inputs.role }}-${{ github.run_id }}
  group: codex-${{ inputs.role }}-${{ github.run_id }}
  cancel-in-progress: false
inlined-imports: true
imports:
  - ./review-tools.md
steps:
  - name: Check out trusted Agent Hub
    uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
    with:
      repository: VanillaIceCube/agent-hub
      ref: ${{ job.workflow_sha }}
      persist-credentials: false
  - name: Verify caller revision
    env:
      EXPECTED: ${{ inputs.implementation }}
      ACTUAL: ${{ job.workflow_sha }}
    run: test "$EXPECTED" = "$ACTUAL"
  - name: Load scoped evidence
    uses: actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333
    with:
      name: review-input-${{ inputs.role }}-${{ github.run_attempt }}
      path: evidence
  - name: Fetch pinned subject
    id: diff
    uses: ./.github/actions/get-pr-diff
    with:
      base_sha: ${{ inputs.base }}
      head_sha: ${{ inputs.head }}
      omit_frontend_npm_lockfile: ${{ github.event.repository.name != 'infrastructure' }}
  - name: Verify evidence before inference
    env:
      DIFF_PATH: ${{ steps.diff.outputs.linediff_path }}
      TRUNCATED: ${{ steps.diff.outputs.truncated }}
      HEAD: ${{ inputs.head }}
      BASE: ${{ inputs.base }}
      ROLE: ${{ inputs.role }}
    run: node .github/scripts/inspect-review.js --initialize
post-steps:
  - name: Return untrusted candidate
    uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9
    with:
      name: review-output-${{ inputs.role }}-${{ github.run_attempt }}
      path: draft.json
      retention-days: 1
      if-no-files-found: error
---
Investigate this pull request as the reviewer identified by the trusted index.
Write only a candidate. The publisher owns GitHub delivery.
