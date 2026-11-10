# Production screenshot history

The [gallery](https://github.com/dk8827/branch-and-conquer/blob/game-history/README.md) records how the deployed game changes. It is part of the private course repository, so students need repository access to view it.

After the local maintainer publisher validates and publishes a `main` commit, it verifies production's full source revision, opens the real production URL in isolated Chromium at 1920 x 1080, starts a match, waits for gameplay and fonts, and takes a screenshot. It checks the loaded game's build label and verifies production's revision again after capture. A mismatch, browser error, or failed capture stops publication of the evidence.

The image, capture time, source revision, and image digest are committed to the separate `game-history` branch using the personal maintainer's GitHub access outside the test container. Earlier entries retain their GitHub workflow links. The gallery shows 20 captures per page with links to all older pages. A repeat of the same source revision keeps the original capture. Archive writes never change `main`, start another deployment, or count as student contributions.

The local command lock covers publishing, verification, capture, and the archive write. PR previews do not enter this gallery. Codex's periodic maintainer task handles screenshots; students do not need to capture each release themselves. No database or paid screenshot service is required. This local flow needs the instructor's Mac, Docker Desktop, and Codex app running.

History begins with the current production baseline, captured when this mechanism was introduced. Earlier versions are not reconstructed or presented as historical evidence.

## Maintainer operations

Publish course releases with `node scripts/maintainer/run.mjs publish-main`. Check the entire command's result: production may already be live if a later capture/archive step fails. The next run repairs a missing gallery entry, and archiving an existing revision is safe. See [the maintainer workflow](maintainer-workflow.md).

Avoid out-of-band dashboard/CLI deployments: they bypass verification and automatic capture. For a rollback, revert the relevant source changes through a PR and let the maintainer loop validate, publish, and capture the resulting commit. If an emergency manual deployment is unavoidable, record its revision and capture it explicitly using personal course repository access. Do not label a later screenshot as evidence of an earlier release.

The capture script follows the current start/manual controls. A contribution that redesigns that flow must update the capture script with it and validate production capture before integration. Captures are smoke checks and visual history, not a complete gameplay test.
