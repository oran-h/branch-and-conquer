# Production screenshot history

> **Legacy publishing notes.** The release steps below were written for a local Docker verification flow that published to Cloudflare Workers. Production now deploys from `main` on Vercel (see [`vercel.json`](../vercel.json)). Commands that call Wrangler, such as `publish-main`, `preview`, and `rollback`, will not work until they are adapted.

The [gallery](https://github.com/dk8827/branch-and-conquer/blob/game-history/README.md) records how the deployed game changes. It is part of the private repository, so viewers need repository access to view it.

After the local maintainer publisher validates and publishes a `main` commit, it verifies production's full source revision, opens the real production URL in isolated Chromium at 1920 x 1080, starts a match, waits for gameplay and fonts, and takes a screenshot. It checks the loaded game's build label and verifies production's revision again after capture. A mismatch, browser error, or failed capture stops publication of the evidence.

The image, capture time, source revision, and image digest are committed to the separate `game-history` branch using the personal maintainer's GitHub access outside the test container. A publisher-only ruleset restricts writes to `oran-h`; a separate ruleset blocks deletion and force pushes without a publisher bypass. The maintainer reconciles these protections before publishing. Earlier entries retain their GitHub workflow links. The gallery shows 20 captures per page with links to all older pages. A repeat of the same source revision keeps the original capture. Archive writes never change `main`, start another deployment, or count as contributor contributions.

The local command lock covers publishing, verification, capture, and the archive write. PR previews do not enter this gallery. Codex's periodic maintainer task handles screenshots; contributors do not need to capture each release themselves. No database or paid screenshot service is required. This local flow needs the maintainer's Mac, Docker Desktop, and Codex app running.

History begins with the current production baseline, captured when this mechanism was introduced. Earlier versions are not reconstructed or presented as historical evidence.

## Maintainer operations

Publish releases with `node scripts/maintainer/run.mjs publish-main`. Check the entire command's result: production may already be live if a later capture/archive step fails. The next run repairs a missing gallery entry, and archiving an existing revision is safe. See [the maintainer workflow](maintainer-workflow.md).

Use the maintainer's recorded recovery flow rather than an out-of-band deployment. `rollback --reason-file FILE` freezes ordinary releases, quarantines the rejected main revision, restores a recorded known-good Cloudflare version, and verifies its source revision. The next scheduled cycle cannot undo that rollback by republishing the quarantined commit. Known rollback targets already have gallery evidence; a recovery event is recorded in the local release journal, rather than rewriting their original screenshots. A new repair PR must pass verification before `merge --recovery` and `publish-main --recovery` resume normal releases. Codex can perform this routine recovery without an owner click.

An unexpected production revision is preserved and freezes the publisher for investigation. Capture/archive failures block ordinary merges but can be retried for the same version without redeployment. If a new capture is ever needed after an exceptional manual deployment, capture the actual revision at that time; do not label it as evidence of an earlier release. See [maintainer recovery](maintainer-workflow.md#release-freeze-and-recovery).

The capture script follows the current start/manual controls. A contribution that redesigns that flow must update the capture script with it and validate production capture before integration. Captures are smoke checks and visual history, not a complete gameplay test.
