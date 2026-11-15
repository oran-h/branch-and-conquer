# Build and test your changes

Choose checks that demonstrate the behavior you changed, then record the commands and results in your PR. Passing automated checks should be supported by gameplay inspection when the change affects what a player sees or does.

## Commands

| Command                | Purpose                                                                          |
| ---------------------- | -------------------------------------------------------------------------------- |
| `pnpm check`           | Type checking, ESLint, formatting checks, simulation tests, and production build |
| `pnpm test`            | Run headless scenarios and unit tests once                                       |
| `pnpm test:watch`      | Rerun scenarios while developing                                                 |
| `pnpm test:production` | Check the built game, issue links, version, and diagnostics                      |
| `pnpm test:browser`    | Run desktop browser smoke checks                                                 |
| `pnpm test:match`      | Run the longer real-time match check on desktop Chromium                         |
| `pnpm benchmark`       | Measure a fixed simulation workload                                              |
| `pnpm build`           | Build the static game into `apps/web/dist`                                       |
| `pnpm preview`         | Serve the production build locally after building                                |
| `pnpm format`          | Format source and documentation                                                  |

## Headless behavior

Scenarios in `packages/testing` exercise harvesting and delivery, production and refunds, queue/population reservations, blocked exits, resource depletion, overlapping commands, movement completion, congestion, combat, deterministic continuation, opponent behavior, and match outcomes. They use the browser-independent engine and legal commands.

Add scenarios for a new rule and its interactions with existing systems. For a repair, reproduce the problem and demonstrate that the scenario detects it before the fix. Preserve deterministic results when changing update order or navigation; explain an intentional compatibility change in the PR.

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

The browser projects and isolated production capture select Chromium's SwiftShader WebGL implementation, so verification exercises WebGL without requiring host GPU access. These launch flags affect test/capture Chromium only; they do not change players' browser settings or container isolation. Both viewport projects cover game interactions. The plain HTML autoplay-driver scenarios and the real-time versus stepped state comparison run once in the desktop project. Local runs default to one browser worker. The four-CPU maintainer development run sets `BAC_PARALLEL_VIEWPORTS=1` to run one worker per viewport. Production and the standalone complete match run sequentially. Original assertion budgets, scenario limits and exact expected results are retained. Performance must still be measured separately with a documented comparable workload.

Both development and production also run `renderer-support.spec.ts`: actual disabled WebGL must show guidance without booting the match, and rejected/lost contexts must recover after graphics becomes available and Retry reloads the page. The ordinary development and production skirmish smoke tests assert that the battlefield actually uses WebGL at startup. Screenshots of the unavailable-device screen are retained at both required viewport sizes.

The development smoke checks cover match startup, canvas selection and orders, production, pause, help, restart, and unexpected JavaScript exceptions at 1366×768 and 1920×1080. They observe state through a development-only read-only hook; that hook is absent from production builds.

### Browser timings

Ordinary development, production, hosted, and standalone match runs write separate Playwright JSON reports under `output/playwright/`. Each report includes the duration and outcome of each test attempt by viewport, including attempts that fail. A filtered run replaces the report for that suite. The maintainer full-match gate selects its own JSON evidence file. To see the ten longest attempts from the most recent development or production run:

```sh
pnpm test:timings
pnpm test:timings output/playwright/production-report.json
```

When validating the [#76 camera repair](https://github.com/dk8827/branch-and-conquer/issues/76), run the large-desktop HQ case first. The second command runs the entire suite, including the related Sentinel cases at both sizes, only after the focused check passes:

```sh
pnpm test:browser tests/browser/baked-targets.spec.ts --project=large-desktop \
  --grep 'an attack click on the enemy headquarters.*at the starting zoom$' && pnpm test:browser
```

### Deterministic stepping

Real-time browser checks advance the simulation from frame time. For scenarios that need game time to pass, the development hook `window.__BAC__.advance(ticks)` runs exactly `ticks` simulation ticks through the same per-tick path as normal play (opponent commands, command validation, and system order) and returns `{ advanced, tick, outcome }`.

- `ticks` must be an integer from 1 to 12000 (ten minutes of game time); other values throw `RangeError` without changing state.
- Before the match starts it advances nothing.
- While paused it still advances. Pause stops only the real-time clock, so a test can pause and then step an exact number of ticks.
- It stops at the tick where the match ends and advances nothing afterwards.

Use it alongside the real-time checks, not instead of them. `tests/browser/deterministic.spec.ts` shows the pattern: issue orders through the real interface, pause, step, then assert the resulting state. It also checks that stepping reaches the identical serialized state as real-time play. Like the rest of `__BAC__`, the hook exists only in development builds; `pnpm test:production` asserts it is absent.

`pnpm test:match` runs the longer match through real controls and checks the outcome and result-screen restart. Allow several minutes for it to finish. Normal browser smoke runs skip this longer check. The maintainer helper automatically requires it for gameplay, shared-contract, and relevant test/build changes; a skipped or empty run does not satisfy the release gate. Use `pnpm test:match --list` to inspect the selected case without running it.

The autoplay helper gives each real pointer action up to five seconds to become visible, enabled and stable, including software-rendered frame delays. It returns without a click only when the match result appears or the control becomes unavailable; an unexpected obstruction or other error still fails. Changes or renames to this helper or its regression require additional control review and a real complete match. A moving-button regression verifies that it waits for a finite layout transition and delivers one trusted click. This functional deadline does not change assertion limits, the twelve-minute match scenario, or performance measurement requirements.

The Field manual shows the build revision and can download a diagnostic JSON with the current snapshot and up to 200 recent accepted commands. Review it before attaching it to a bug report. The file supports investigation and trusted snapshot continuation; it is not a complete match replay or a validated upload format.

Maintainers run the complete suite in isolated local containers through Codex desktop. GitHub's required `validate` check verifies a maintainer receipt for the exact current PR head, base, and merge candidate; student-reported checks do not replace it. The same browser sizes and assertions remain required. See [the maintainer workflow](maintainer-workflow.md) for the review loop and evidence format.

The local publisher validates the merged `main` build again, publishes that exact artifact, verifies the deployed revision and hosted browser behavior, and takes a real browser screenshot for the [production gallery](production-history.md). Persistent release state blocks ordinary merges during recovery and prevents a quarantined revision from being republished. The gallery is protected repository history. Detailed local logs, sources, and artifacts are retained under the instructor's ignored `output/maintainer` directory; safe retention removes obsolete reinstallable dependencies and successful build copies. GitHub does not rerun the expensive suite or store duplicate game builds on each push.

Screenshots, traces, and browser reports are local artifacts under `output/playwright/`, `test-results/`, and `playwright-report/`. Attach useful evidence to your PR; these directories are excluded from version control. Curated documentation images belong in `docs/images/`.

## Performance work

`pnpm benchmark` begins with approximately 200 mobile units and runs 1,000 simulation ticks with active combat. Its JSON output includes elapsed time, runtime version, remaining unit count, and state hash. Combat reduces the population during the workload.

Compare before and after on the same machine, runtime, and workload. Include enough measurements to support the claimed improvement and account for changes in behavior. A timing recorded on another computer is not a universal pass/fail threshold.

## Before requesting review

Run `pnpm check` and the browser checks relevant to your change. Inspect screenshots for clipping, unreadable controls, and missing feedback. Play the affected interaction and check a complete match when your change can alter the economy, combat, navigation, or outcome. Record any check you could not run and the reason.
