# Production screenshot history

The [gallery](https://github.com/dk8827/branch-and-conquer/blob/game-history/README.md) records how the deployed game changes. It is part of the private course repository, so students need repository access to view it.

After CI validates and publishes a `main` commit, the publishing job verifies production's full source revision, opens the real production URL in Chromium at 1920 x 1080, starts a match, waits for gameplay and fonts, and takes a screenshot. It checks the loaded game's build label and verifies production's revision again after capture. A mismatch, browser error, or failed capture fails the job instead of publishing misleading evidence.

The image, capture time, source revision, image digest, and workflow link are committed to the separate `game-history` branch using the job's short-lived GitHub token. The gallery shows 20 captures per page with links to all older pages. A repeat of the same source revision keeps the original capture. Archive writes never change `main`, start another deployment, or count as student contributions.

The production lock covers publishing, verification, capture, and the archive write. PR previews do not enter this gallery. Screenshots are taken by the deployment automation; students do not need to capture each release themselves. No database, paid screenshot service, or running instructor desktop is required.

History begins with the current production baseline, captured when this mechanism was introduced. Earlier versions are not reconstructed or presented as historical evidence.

## Maintainer operations

Publish all course releases through the CI production job so every published revision is captured before that job releases the production lock. Check the whole job's result: production may already be live if a later capture/archive step fails. The job saves capture evidence for three days. Rerun a failed job after resolving the error; archiving an existing revision is safe.

Avoid out-of-band dashboard/CLI deployments: they bypass both CI and automatic capture. For an intentional rollback, revert the relevant source changes through a PR and let CI publish and capture the resulting commit. If an emergency manual deployment is unavoidable, record its revision and capture it explicitly with `scripts/capture-production.mjs`, then publish with `scripts/publish-game-history.mjs` using personal course repository access. Do not label a later screenshot as evidence of an earlier release.

The capture script follows the current start/manual controls. A contribution that redesigns that flow must update the capture script with it and validate production capture before integration. Captures are smoke checks and visual history, not a complete gameplay test.
