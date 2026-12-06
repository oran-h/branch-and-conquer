# Production screenshot history

The [gallery](https://github.com/oran-h/branch-and-conquer/blob/game-history/README.md) records how the deployed game changes.

After `CD production` promotes a verified `main` commit on Vercel and confirms the live revision and hosted browser checks, it captures a `1920 × 1080` starting-game screenshot and archives the image, capture metadata, and digest on the protected `game-history` branch (`scripts/publish-game-history.mjs`).

A publisher-only ruleset restricts `game-history` writes to the release bot, while a separate integrity ruleset prevents deletion or force-pushes. Gallery entries show 20 captures per page with links to older pages. A repeat of the same source revision keeps the original capture. Archive writes never change `main`, start another deployment, or count as contributor contributions.

PR previews do not enter this gallery. For release freezes, promotion checks, and rollback behavior, see [the release process](release-process.md).

The capture script (`scripts/capture-production.mjs`) follows the current start/manual controls. A contribution that redesigns that flow must update the capture script with it and validate production capture before integration. Captures are smoke checks and visual history, not a complete gameplay test.
