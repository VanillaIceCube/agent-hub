---
name: deploy-judeverse-issues
description: Promote merged JudeVerse work from main to configured production targets via PRs, monitor the rollout, rotate Docker images, and close verified tickets.
---

# Deploy JudeVerse issues

## Inspect the shared production host

Use the DigitalOcean Docker Agent first. If its report covers the checks below, record the results in the deployment handoff. If it is unavailable or a check needs direct inspection, use the approved desktop SSH connection for the missing evidence.

- **Release and rollback.** Match the running services to the SHA and immutable image IDs or digests in the [production deployment records](https://github.com/VanillaIceCube/infrastructure/blob/main/deploy/README.md#active-production-release). Record the current and preceding healthy images for each service and confirm the rollback images are present. For a first deployment, record that there is no release to roll back to.
- **Capacity.** Check available bytes on the filesystems holding Docker images and the launcher's backup. Compare each filesystem's free space with its expected peak additional use, including both demands when they share a filesystem.
- **Readiness.** Record service health and run the target's read-only probes against the current release. For apps, check the direct backend and the public routes against the responses in the app's readiness policy.

For desktop SSH, use the operator-approved user, host and port. Verify the known-hosts entry for that destination against the operator's independently supplied fingerprint. In the command below, substitute the verified known-hosts file and approved destination. The GitHub Actions secret `DEPLOY_SSH_KEY` is solely for the deployment workflow.

```text
ssh -F none -o IdentityFile=~/.ssh/desktop-local -o IdentitiesOnly=yes -o IdentityAgent=none -o PreferredAuthentications=publickey -o StrictHostKeyChecking=yes -o UserKnownHostsFile=VERIFIED_HOSTS -o GlobalKnownHostsFile=none -o UpdateHostKeys=no -p PORT USER@HOST
```

If host verification, authentication or an inspection check fails, report the target, failed step and missing evidence to the owner and pause promotion. Do not search for other keys, retry an identity from command history or change host access. During a dry run or production hold, stop after inspection, even when all checks pass. Leave promotion, rollout and cleanup for an authorized deployment.

## Promote main

1. Read the merge handoff or reconstruct it from the named tickets and merged PRs. Check the repositories listed in [manage-judeverse-issues](../manage-judeverse-issues/SKILL.md) for live release branches and deploy workflows. Read the ticket acceptance criteria. Identify actual production targets and dependencies. A template workflow alone does not establish a live deployment.
2. For each applicable target, compare remote `main` against its production branch (currently `env-prod` for the live apps). Promotion ships the whole delta. Identify included PRs, production-only changes and conflicts. Surface any conflict or unexpected overwrite before proceeding. Reuse an existing promotion PR or create one from `main` to the configured production branch. Use non-closing ticket references until live verification.

   For Infrastructure's gateway, confirm `GATEWAY_DEPLOY_ENABLED=true` and that the repository owner will promote the reviewed source and workflow to `env-prod`. A retry requires both the original actor and the retrying actor to be the owner. Verify that the reviewed transport pins the independently configured SSH host fingerprint, scopes the GitHub token to the CLI, and keeps the SSH key in a private temporary file. [Gateway runbook](https://github.com/VanillaIceCube/infrastructure/blob/main/gateway/README.md#operations)

   Before promotion, check that the repository Actions variables match the operator-approved SSH destination and fingerprint, and confirm by name that the `DEPLOY_SSH_KEY` repository secret exists. Anyone who can replace the deployment workflow is privileged because they can change how it uses that secret. Check repository access and branch rules to verify that only trusted identities have that ability. Hold promotion if the settings or those identities cannot be verified. [Gateway authorization decision](https://github.com/VanillaIceCube/infrastructure/issues/41)

   If the host needs setup, pause promotion and obtain separate authorization from the designated host operator before creating host paths, networks, or credentials. Before merging, verify that the reviewed proxy configuration mounts only gateway configuration and certificates, all read-only. Hold promotion if any application data is mounted or if mount isolation cannot be verified.

3. Before merging, [inspect the shared production host](#inspect-the-shared-production-host) and save the inventory for rollback. On a shared host, finish one rollout and its cleanup before starting the next if their combined peak disk usage is uncertain. If capacity is insufficient, notify the owner with the observed space and preserve the working release. Merge through normal production gates with `--match-head-commit` set to the inspected main SHA. Inspect any changed delta first. On resumption, check the deployed revision and existing runs before initiating another promotion.

## Watch production

For the gateway, check that the **Deploy gateway** run for the promoted SHA passed the reviewed-source and workflow authorization step before it used SSH credentials, then verify the launch step succeeded.

Follow the deployment triggered by each merged SHA through completion. Use the [same inspection procedure](#inspect-the-shared-production-host) to verify the promoted revision, running images and readiness. Exercise the ticket's observable acceptance criteria.

Notify the owner promptly of a blocked promotion, skipped deployment, failed probe, or unhealthy service. Include the target, run link, failing step, observed impact and last known healthy release. Preserve recovery evidence, hold dependent promotions, and keep monitoring independent runs already underway.

## Rotate images and close tickets

- After a healthy deployment, retain **two releases per deployed service** on the VM: the verified current image and the image from the immediately preceding healthy deployment. For an app, account for both backend and frontend. Use the pre-deploy inventory and trusted release records to identify them, including after a retry. A first deployment may have only one image. Leave the previous backup in place until the new rollback pair is verified.
- Coordinate with the host's deployment locks so inventory and deletion cannot race another rollout. Compare exact local image IDs, tags and container references, including stopped containers and other apps on the host. Remove only older, positively identified images belonging exclusively to that service and unused by containers or other retained releases. Skip ambiguous or shared references and report them. Avoid forced removal and host-wide pruning. The launcher's private `before-migration/` archives and database snapshots have their own retention policy.
- Recheck service health, retained images and free space after cleanup. Report any incomplete rotation. When all production targets required by the tickets pass live acceptance, use [manage-judeverse-issues](../manage-judeverse-issues/SKILL.md) to record the promotion PR, deployed revision, run and verification. Close the satisfied tickets as **Done** and verify the shared board. Keep a ticket open in **In review** if any of its targets or acceptance checks are still pending.
