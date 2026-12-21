---
name: Codex triage
on:
  stale-check: false
  bots: ["dependabot[bot]", "clerk-kent-bookkeeper[bot]"]
  workflow_call:
    inputs:
      role:
        type: string
        required: true
      suffix:
        type: string
        required: false
        default: ""
      digest:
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
  ((github.ref == 'refs/heads/main' &&
  ((inputs.role == 'issues' && vars.AGENT_HUB_ISSUE_TRIAGE_ENABLED == 'true' && (github.event_name == 'issues' || github.event_name == 'workflow_dispatch')) ||
  (inputs.role == 'alerts' && vars.AGENT_HUB_SECURITY_TRIAGE_ENABLED == 'true' && (github.event_name == 'schedule' || github.event_name == 'workflow_dispatch')))) ||
  (vars.AGENT_HUB_REVIEW_PUBLISHING_ENABLED == 'true' && vars.CODEX_COLLABORATION_ENABLED == 'true' &&
  github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository &&
  (inputs.role == 'code' || inputs.role == 'build' || inputs.role == 'security')))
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
max-turns: 5
observability:
  otlp: false
concurrency:
  job-discriminator: ${{ inputs.role }}-${{ github.run_id }}${{ inputs.suffix }}
  group: triage-${{ inputs.role }}-${{ github.run_id }}${{ inputs.suffix }}
  cancel-in-progress: false
inlined-imports: true
imports:
  - ./triage-tools.md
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
      name: triage-input-${{ inputs.role }}-${{ github.run_attempt }}${{ inputs.suffix }}
      path: evidence
  - name: Check the task before inference
    env:
      TASK_DIGEST: ${{ inputs.digest }}
      ROLE: ${{ inputs.role }}
      IMPLEMENTATION: ${{ job.workflow_sha }}
    run: node .github/scripts/triage-task.js verify
post-steps:
  - name: Return one untrusted decision
    uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9
    with:
      name: triage-output-${{ inputs.role }}-${{ github.run_attempt }}${{ inputs.suffix }}
      path: decision.json
      retention-days: 1
      if-no-files-found: error
---
Handle the scoped task. Classify a public issue, group anonymous alerts or answer a specialist question.
Do not post comments or modify GitHub.
