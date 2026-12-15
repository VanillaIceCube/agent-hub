---
name: deploy-judeverse-issues
description: Promote merged JudeVerse work from main to configured production targets via PRs, monitor the rollout, rotate Docker images, and close verified tickets.
---

# Deploy JudeVerse issues

## Promote main

1. Read the merge handoff or reconstruct it from the named tickets and merged PRs. Check the repositories listed in [manage-judeverse-issues](../manage-judeverse-issues/SKILL.md) for live release branches and deploy workflows. Read the ticket acceptance criteria. Identify actual production targets and dependencies. A template workflow alone does not establish a live deployment.
2. For each applicable target, compare remote `main` against its production branch (currently `env-prod` for the live apps). Promotion ships the whole delta. Identify included PRs, production-only changes and conflicts. Surface any conflict or unexpected overwrite before proceeding. Reuse an existing promotion PR or create one from `main` to the configured production branch. Use non-closing ticket references until live verification.

   For Infrastructure's gateway, confirm `GATEWAY_DEPLOY_ENABLED=true` and that the repository owner will promote the reviewed source and workflow to `env-prod`. A retry requires both the original actor and the retrying actor to be the owner. Verify that the reviewed transport pins the independently configured SSH host fingerprint, scopes the GitHub token to the CLI, and keeps the SSH key in a private temporary file. [Gateway runbook](https://github.com/VanillaIceCube/infrastructure/blob/main/gateway/README.md#operations)

   Before promotion, check that the repository Actions variables match the operator-approved SSH destination and fingerprint, and confirm by name that the `DEPLOY_SSH_KEY` repository secret exists. Anyone who can replace the deployment workflow is privileged because they can change how it uses that secret. Check repository access and branch rules to verify that only trusted identities have that ability. Hold promotion if the settings or those identities cannot be verified. [Gateway authorization decision](https://github.com/VanillaIceCube/infrastructure/issues/41)

   If the host needs setup, pause promotion and obtain separate authorization from the designated host operator before creating host paths, networks, or credentials. Before merging, verify that the reviewed proxy configuration mounts only gateway configuration and certificates, all read-only. Hold promotion if any application data is mounted or if mount isolation cannot be verified.

3. Before merging, record the healthy release and immutable image IDs or digests per service, or record a first deployment. Check free space for the new images and the launcher's backup. On a shared host, finish one rollout and its cleanup before starting the next if their combined peak disk usage is uncertain. If capacity is insufficient, notify the owner with the observed space and preserve the working release. Merge through normal production gates with `--match-head-commit` set to the inspected main SHA. Inspect any changed delta first. On resumption, check the deployed revision and existing runs before initiating another promotion.

## Watch production

For the gateway, check that the **Deploy gateway** run for the promoted SHA passed the reviewed-source and workflow authorization step before it used SSH credentials, then verify the launch step succeeded.

Follow the deployment triggered by each merged SHA through completion. Verify the intended revision and image digests actually serve traffic, then exercise the repo's readiness probes and the ticket's observable acceptance criteria. For the apps these include direct backend and public route checks. Use the DigitalOcean Docker container agent when available, or inspect the authorized VM when logs, disk space, image identity or health need investigation.

Notify the owner promptly of a blocked promotion, skipped deployment, failed probe, or unhealthy service. Include the target, run link, failing step, observed impact and last known healthy release. Preserve recovery evidence, hold dependent promotions, and keep monitoring independent runs already underway.

## Rotate images and close tickets

- After a healthy deployment, retain **two releases per deployed service** on the VM: the verified current image and the image from the immediately preceding healthy deployment. For an app, account for both backend and frontend. Use the pre-deploy inventory and trusted release records to identify them, including after a retry. A first deployment may have only one image. Leave the previous backup in place until the new rollback pair is verified.
- Coordinate with the host's deployment locks so inventory and deletion cannot race another rollout. Compare exact local image IDs, tags and container references, including stopped containers and other apps on the host. Remove only older, positively identified images belonging exclusively to that service and unused by containers or other retained releases. Skip ambiguous or shared references and report them. Avoid forced removal and host-wide pruning. The launcher's private `before-migration/` archives and database snapshots have their own retention policy.
- Recheck service health, retained images and free space after cleanup. Report any incomplete rotation. When all production targets required by the tickets pass live acceptance, use [manage-judeverse-issues](../manage-judeverse-issues/SKILL.md) to record the promotion PR, deployed revision, run and verification. Close the satisfied tickets as **Done** and verify the shared board. Keep a ticket open in **In review** if any of its targets or acceptance checks are still pending.
