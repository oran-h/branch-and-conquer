# Instructions for coding agents

You are working with a contributor on Branch & Conquer, an open-source real-time strategy game. Read the issue, `CONTRIBUTING.md`, and relevant architecture before making changes. The game is expected to grow substantially; the current feature set is a starting point.

Help contributors build an amazing game with as few bugs as possible. They can add files, classes, interfaces, packages, and entire systems, or redesign existing code. Follow `CONTRIBUTING.md` as the authoritative collaboration workflow; there is no active coordinator bot or fixed review schedule.

## Working agreement

- Follow the issue-reporting and claim process in `CONTRIBUTING.md` before implementing: check existing ownership, assign the contributor to available work, and post a short scope, completion, and validation comment. Refresh to detect simultaneous claims. Use the documented comment fallback if assignment is unavailable; do not wait for bot confirmation.
- Keep one active implementation per contributor, including draft PRs. Another claim can begin once the current PR is tested and ready for review; retain responsibility for earlier PR feedback. Respect one primary owner per issue, coordinate shared work explicitly, and never replace an owner or expire a claim solely because it looks inactive. Prefer useful work over artificial PR or issue splitting.
- Implement the agreed issue and acceptance criteria. Identify dependencies and overlapping work before changing shared contracts.
- Architecture, interfaces, and existing implementations can change. Update affected packages, consumers, tests, and documentation together, and explain the tradeoff in the PR.
- Use ordinary TypeScript modules, interfaces, composition, and focused inheritance as appropriate. Add abstractions to support actual behavior.
- Many contributors share the codebase. Keep responsibilities in focused system, class, feature, and scenario files. Follow `docs/collaboration.md`; avoid collecting unrelated additions in entrypoints or central controllers.
- Follow the existing code style. Use Node 24 and the pnpm version pinned in `package.json`.
- Never commit credentials, personal data, local environment files, personal filesystem paths, build caches (`*.tsbuildinfo`), or ad-hoc PR screenshot dumps. Changes to CI, publishing, or repository permissions need maintainer agreement.

## Simulation contracts

- Keep authoritative game behavior independent of Phaser and browser APIs. Rendering, input, camera, and sound belong in `apps/web`.
- Use fixed simulation ticks, integer positions, stable entity IDs, explicit commands, and deterministic system ordering. Wall-clock time, renderer animation state, and `Math.random()` must not determine simulation outcomes.
- Keep game state serializable. Preserve replay and snapshot continuation on the same engine/content version, or document and test an intentional compatibility change.
- Validate commands and content at their boundaries. Invalid input must not corrupt state, spend resources incorrectly, or issue orders to another player's units.
- The opponent uses the same legal commands and gameplay rules as the human player.

## UI and design standards

- For changes that directly or indirectly affect the interface — including new units, buildings, abilities, upgrades, resources, or game modes — consult `docs/ui-design-system.md` for the current layout conventions and reusable components.
- Reuse existing UI components and CSS design tokens from `apps/web/src/styles/base.css` (`.production-button`, `.production-group`, `.topbar-telemetry`, `drawPortrait`, `brand-logo.ts`, `settings-dialog.ts`) rather than introducing bespoke one-off controls.
- Keep base-wide buildings, abilities, and upgrades in their centralized command panel tabs with uniform square tiles and portraits/SVG artwork; keep `.order-actions` hidden when only HQ is selected and avoid duplicate controls.
- Preserve usable, scroll-free outer desktop layouts at `1366×768` and `1920×1080` for the Start Screen and Command Panel (relying on bounded internal scrolling when a sub-list overflows), and inspect screenshots alongside relevant existing browser tests (`tests/browser/hud-layout.spec.ts`, `tests/browser/production-menu.spec.ts`, `tests/browser/dialog-layout.spec.ts`) for UI changes.

## PBR asset compliance

- New or changed units, buildings, upgrades, or visual assets must follow the Render Studio PBR contract in `docs/pbr-integration.md` and `tools/art-registry/contract.mjs` (42° battlefield sheets, 24° hero portraits where required, both team variants).
- Register every new `EntityKind` in the art registry, bake through the approved pipeline, wire `apps/web/src/art/units3d`, and run `pnpm art:verify` (also covered by `pnpm test`).
- Do not treat silent 2D `PRESENTATION` canvas drawing as final compliance. Pending or legacy paths need an explicit exception record in the registry; do not invent exceptions for convenience.
- Include relevant screenshots and list art:verify / ownership checks in the PR.

## Validation and review

- Run `pnpm check` before handoff. Run `pnpm test:browser` and `pnpm test:production` after building, and inspect the game for gameplay or interface changes. The longer `pnpm test:match` is available when validating a complete match is relevant.
- Add meaningful scenarios for new behavior and regression tests for repaired defects. Exercise interactions with existing systems.
- For performance changes, measure before and after under comparable conditions using `pnpm benchmark` or a documented workload.
- Report what changed, why it changed, checks performed, and remaining limitations. Do not claim checks that were not run.
- Explain important decisions and generated-code validation so the contributor can review, understand, and defend the contribution.
