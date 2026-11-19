# Build and test your changes

Choose checks that demonstrate the behavior you changed, then record the commands and results in your PR. Passing automated checks should be supported by gameplay inspection when the change affects what a player sees or does.

## Commands

| Command                | Purpose                                                                          |
| ---------------------- | -------------------------------------------------------------------------------- |
| `pnpm check`           | Type checking, ESLint, formatting checks, simulation tests, and production build |
| `pnpm test`            | Run headless scenarios once                                                      |
| `pnpm test:watch`      | Rerun scenarios while developing                                                 |
| `pnpm test:production` | Check the built game, issue links, version, and diagnostics                      |
| `pnpm test:browser`    | Run the small native journey at both sizes                                       |
| `pnpm test:match`      | Run the accelerated complete-match browser check                                 |
| `pnpm benchmark`       | Measure a fixed simulation workload                                              |
| `pnpm build`           | Build the static game into `apps/web/dist`                                       |
| `pnpm preview`         | Serve the production build locally after building                                |
| `pnpm format`          | Format source and documentation                                                  |

## Headless behavior

Scenarios in `packages/testing` exercise harvesting and delivery, production and refunds, queue/population reservations, blocked exits, resource depletion, overlapping commands, movement completion, congestion, combat, deterministic continuation, opponent behavior, and match outcomes. They use the browser-independent engine and legal commands.

Add scenarios for a new rule and its interactions with existing systems. For a repair, reproduce the problem and demonstrate that the scenario detects it before the fix. Preserve deterministic results when changing update order or navigation; explain an intentional compatibility change in the PR.

### Full-skirmish functional deadlines

`pnpm test` still runs every headless case once. The `unit` Vitest project keeps the existing five-second deadline; the `skirmish` project contains only `packages/testing/src/opponent.test.ts` and gives its full-skirmish cases 30 seconds. Both cases retain their 18,000-tick bounds, legal player/opponent commands and outcome/economy assertions. The second case already had an explicit 30-second deadline. Issue #243 reports the first case taking roughly 15–19 seconds on Windows unchanged main; the isolated maintainer run took about three seconds. These host-dependent observations do not establish a cross-host game-performance regression.

The longer functional deadline does not make the simulation faster, delay a successful test, change browser deadlines or replace a benchmark. The combined required browser budget remains 300 seconds. Keep failures and investigate a wrong outcome or an exceeded functional deadline rather than repeating unchanged work until green. A focused diagnostic can use `pnpm exec vitest run --project skirmish`; it does not replace `pnpm check`. Avoid a global `--testTimeout` override when reporting the normal configured checks.

## Browser requirements

Use a current desktop browser with WebGL graphics available. The battlefield does not fall back to Phaser's Canvas renderer. If context creation returns null, throws or returns an already-lost context, the startup screen explains the requirement and offers a keyboard-accessible full-page Retry. Enable graphics acceleration or update the browser/graphics driver if necessary. Canvas 2D remains in use for text, minimap and artwork utilities.

## Browser flows

Install Chromium once before the first browser run:

```sh
pnpm exec playwright install chromium
pnpm test:browser
```

On Linux, `pnpm exec playwright install --with-deps chromium` also installs required system libraries. Browser checks use port 5173 and can start the development server automatically. If that port already serves this project, the checks can reuse it.

After a production build, run `pnpm test:production`. This starts Vite preview on port 4173 and tests the actual bundled assets at both desktop resolutions, including production controls, precise unavailable-action feedback, build information, issue links, diagnostic download, and restart. It verifies the development hook is absent. Set `BAC_BASE_URL` to a deployed game URL to run the same checks against hosting.

The browser projects and isolated production capture select Chromium's SwiftShader WebGL implementation, so verification exercises WebGL without requiring host GPU access. These launch flags affect test/capture Chromium only; they do not change players' browser settings or container isolation. Both required viewport projects run sequentially in the existing two-CPU container. The routine suite now shares a single game boot across a native journey at each size: menu/help, settings and persistence, fullscreen, canvas selection and orders, production controls, keyboard hint accessibility, pause/dialog selection, zoom/resize and reset. Production checks retain actual WebGL, absence of development hooks, controls, unavailable-action feedback, revision/issue links, diagnostics and restart. The genuine disabled-WebGL path retains keyboard Retry and failure-screen screenshots at both sizes. Redundant development/production startup and three injected context reload variants were removed; rejected/lost context factory branches now have fast unit tests.

The required development, production and accelerated complete-match browser commands together have a 300-second wall-time budget **per verified revision**, including browser/server startup. A slow run fails visibly with all evidence preserved; the budget does not make skipped or truncated checks pass. Independent actual-main and hosted release observations remain additional work. Detailed case timing is available with `--reporter=json`; the maintainer records command timings in its exact-revision result.

Use `pnpm test:browser:feature tests/browser/sniper-tower.spec.ts` (or another explicit file) for focused rendering/input diagnosis. These remaining feature scenarios are no longer all run on every PR. Add fast unit/simulation tests for rules and boundary cases, and use browser coverage for native input, pixels, integration and accessibility. A new feature still needs relevant play/render evidence at both sizes; a small smoke run alone does not establish feature correctness.

### Camera readiness before native clicks

Development-only `screenPoint()` measurements describe the last drawn camera.
After native minimap movement or wheel input, wait for `viewDrawn()` before
calculating a pointer target. Use the normal five-second assertion deadline;
an unchanged coordinate read or a fixed sleep does not establish readiness.
For wheel input, first assert the exact zoom expected from the delivered steps,
including its clamp, then wait for the completed render. Preserve native clicks,
pixel/target assertions, both viewport sizes and existing scenario deadlines.
`drawn-view.spec.ts` checks pending input and rendered camera-bound no-ops;
`sniper-tower.spec.ts` applies the wait before measuring either rifle target.

### Deterministic stepping

Real-time browser checks advance the simulation from frame time. For scenarios that need game time to pass, the development hook `window.__BAC__.advance(ticks)` runs exactly `ticks` simulation ticks through the same per-tick path as normal play (opponent commands, command validation, and system order) and returns `{ advanced, tick, outcome }`.

- `ticks` must be an integer from 1 to 12000 (ten minutes of game time); other values throw `RangeError` without changing state.
- Before the match starts it advances nothing.
- While paused it still advances. Pause stops only the real-time clock, so a test can pause and then step an exact number of ticks.
- It stops at the tick where the match ends and advances nothing afterwards.

Use it for deterministic integration checks; it does not measure real-time pacing. `tests/browser/complete-match.spec.ts` issues native production controls, pauses, advances normal engine/opponent ticks to an actual outcome, and restarts through the result screen. `tests/unit/match-loop.test.ts` checks frame/stepping state identity and all start, pause, visibility, input and end boundaries without booting WebGL. Like the rest of `__BAC__`, the hook exists only in development builds; `pnpm test:production` asserts it is absent.

`pnpm test:match` runs the accelerated complete-match browser check. It reaches a real engine outcome using the development hook, then tests the actual result screen and native restart. Gameplay/shared-contract/build changes still require it, with a nonempty passing report. It is not evidence that a human played the match at real-time speed. `pnpm test:soak` retains the longer native real-time autoplay scenario as an explicit diagnostic; allow several minutes when choosing it. Both commands accept `--list`.

The autoplay helper gives each real pointer action up to five seconds to become visible, enabled and stable, including software-rendered frame delays. It returns without a click only when the match result appears or the control becomes unavailable; an unexpected obstruction or other error still fails. Changes or renames to this helper or its regression require additional control review and a complete-match check. A moving-button regression verifies that it waits for a finite layout transition and delivers one trusted click. This functional deadline does not change assertion limits, the twelve-minute match scenario, or performance measurement requirements.

The Field manual shows the build revision and can download a diagnostic JSON with the current snapshot and up to 200 recent accepted commands. Review it before attaching it to a bug report. The file supports investigation and trusted snapshot continuation; it is not a complete match replay or a validated upload format.

Maintainers run the complete suite in isolated local containers through Codex desktop. GitHub's required `validate` check verifies a maintainer receipt for the exact current PR head, base, and merge candidate; student-reported checks do not replace it. The small routine browser suite preserves both sizes. See [the maintainer workflow](maintainer-workflow.md) for the review loop and evidence format.

The local publisher validates the merged `main` build again, publishes that exact artifact, verifies the deployed revision and hosted browser behavior, and takes a real browser screenshot for the [production gallery](production-history.md). Persistent release state preserves freezes and quarantines, while independently healthy main permits integration during release-only recovery and prevents a quarantined revision from being republished. The gallery is protected repository history. Detailed local logs, sources, and artifacts are retained under the instructor's ignored `output/maintainer` directory; safe retention removes obsolete reinstallable dependencies and successful build copies. GitHub does not rerun the expensive suite or store duplicate game builds on each push.

Screenshots, traces, and browser reports are local artifacts under `output/playwright/`, `test-results/`, and `playwright-report/`. Attach useful evidence to your PR; these directories are excluded from version control. Curated documentation images belong in `docs/images/`.

## Performance work

`pnpm benchmark` begins with approximately 200 mobile units and runs 1,000 simulation ticks with active combat. Its JSON output includes elapsed time, runtime version, remaining unit count, and state hash. Combat reduces the population during the workload.

Compare before and after on the same machine, runtime, and workload. Include enough measurements to support the claimed improvement and account for changes in behavior. A timing recorded on another computer is not a universal pass/fail threshold.

## Before requesting review

Run `pnpm check` and the browser checks relevant to your change. Inspect screenshots for clipping, unreadable controls, and missing feedback. Play the affected interaction and check a complete match when your change can alter the economy, combat, navigation, or outcome. Record any check you could not run and the reason.

## Removed duplicate browser coverage

| Removed browser cases                                                       | Replacement or retained evidence                                                                                                                                                                          |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Three deterministic scenarios, including invalid inputs and state identity  | Fast `tests/unit/match-loop.test.ts`; existing engine replay/outcome scenarios; accelerated browser end/reset                                                                                             |
| Eleven separate menu/settings cases                                         | One native smoke journey per size plus settings/storage unit tests; late dialog-close, pause-panel fullscreen, result-to-menu and exact pan-speed browser variants removed rather than claimed equivalent |
| Standalone skirmish and portrait scenarios                                  | Native selection/orders/portrait/pause/reset journey; production portrait long-task check and production queue/feedback checks; per-kind/team pixel fingerprints and post-restart pixel identity removed  |
| Three rejected/lost context reload variants and duplicate supported startup | Direct factory boundary unit tests; real disabled-WebGL keyboard Retry and production WebGL smoke                                                                                                         |

The standalone real-time movement/production waits and secondary menu return paths are no longer routine regressions. This is an intentional coverage reduction authorized by the instructor. The optional real-time soak can investigate frame/pacing failures. Focused feature tests remain available; they are not represented as having run unless explicitly recorded.

### First-selection performance evidence

The production smoke keeps the 400ms long-task guard for the first portrait selection. It waits for document fonts and two animation frames before opening that observation window; it does not select or warm the portrait first. The existing native journey still exercises immediate startup controls. This guard measures selection after the initial scene settles, not overlapping cold-start performance or a cross-machine benchmark. Each run attaches the raw bounded long-task observations before asserting the unchanged threshold. Startup overlap was previously indistinguishable from portrait work in that measurement. A passing run alone does not explain an earlier failure.
