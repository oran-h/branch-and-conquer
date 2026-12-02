# Build and test your changes

Choose checks that demonstrate the behavior you changed, then record the commands and results in your PR. Passing automated checks should be supported by gameplay inspection when the change affects what a player sees or does.

## Commands

| Command                | Purpose                                                                             |
| ---------------------- | ----------------------------------------------------------------------------------- |
| `pnpm check`           | Type checking, ESLint, formatting checks, simulation tests, and production build    |
| `pnpm test`            | Run headless scenarios once                                                         |
| `pnpm test:watch`      | Rerun scenarios while developing                                                    |
| `pnpm test:production` | Check built-game native controls and disabled-WebGL recovery                        |
| `pnpm test:browser`    | Optional development native journey at both sizes                                   |
| `pnpm test:match`      | Run the accelerated complete-match browser check                                    |
| `pnpm benchmark`       | Measure a fixed simulation workload                                                 |
| `pnpm lab`             | Run one combat laboratory fight headless, e.g. `pnpm lab tank,tank soldier,soldier` |
| `pnpm build`           | Build the static game into `apps/web/dist`                                          |
| `pnpm preview`         | Serve the production build locally after building                                   |
| `pnpm format`          | Format source and documentation                                                     |

## Headless behavior

Scenarios in `packages/testing` exercise harvesting and delivery, production and refunds, queue/population reservations, blocked exits, resource depletion, overlapping commands, movement completion, congestion, combat, deterministic continuation, opponent behavior, and match outcomes. They use the browser-independent engine and legal commands.

Add scenarios for a new rule and its interactions with existing systems. For a repair, reproduce the problem and demonstrate that the scenario detects it before the fix. Preserve deterministic results when changing update order or navigation; explain an intentional compatibility change in the PR.

### Routine headless tests after #528

The `unit` project keeps its ten-second case limit, twenty-second hook/teardown
limits and existing explicit case deadlines. The separate `skirmish` project
and its generic scripted victory test were deleted. The real complete-match
browser check remains mandatory when selected by policy. Maintainer-authorized
coverage reductions in #528 remove low-signal whole-match, balance and generic
replay sampling; they do not change production code or make an old failure pass.
The coaching-tip outcome scenarios (`packages/testing/src/match-tip-outcomes.test.ts`,
#334) follow this: each plays a bounded stretch of real ticks, then stages the end.

The maintainer's earlier ×2 finite ceilings from #257 remain for retained tests:
browser cases/assertions60s/10s, launch60s, server startup120s and the combined
required-browser budget600s. Fixed retained sleeps, polling/retries and gameplay
workloads remain. Successful tests finish immediately. Existing explicit
performance diagnostics retain their thresholds.

## Production smoke and timing diagnostics

Routine production smoke now checks the full expected build revision, real
WebGL, absence of the development hook, a native combat selection/portrait,
one accepted native production command and precise paused rejection at both
sizes. The same checks run against hosted production. Native repeated purchases,
gathered-income accounting, opening the Field manual, issue-link/diagnostic
download and bundled pause-restart are intentionally removed in #528. Fast
command/spending/snapshot tests and explicit feature diagnostics remain where
present; this is reduced coverage, not an equivalent replacement.

Cold first-selection latency remains an explicit diagnostic:

```sh
pnpm exec playwright test --config playwright.production-performance.config.ts
```

Its strict 800ms threshold and raw observations are unchanged. The prior failed
actual-main result from recovery #425 stays recorded; removing unrelated test
work does not clear quarantine or establish a game-performance repair.

## Browser requirements

Use a current desktop browser with WebGL graphics available. The battlefield does not fall back to Phaser's Canvas renderer. If context creation returns null, throws or returns an already-lost context, the startup screen explains the requirement and offers a keyboard-accessible full-page Retry. Enable graphics acceleration or update the browser/graphics driver if necessary. Canvas 2D remains in use for text, minimap and artwork utilities.

## Browser flows

Install Chromium once before the first browser run:

```sh
pnpm exec playwright install chromium
pnpm build
pnpm test:production
```

On Linux, `pnpm exec playwright install --with-deps chromium` also installs required system libraries. The optional development check (`pnpm test:browser`) uses port 5173 and can start the development server automatically.

After a production build, run `pnpm test:production`. This starts Vite preview on port 4173 and tests the actual bundled assets at both desktop resolutions, including real WebGL, native portrait selection and order acknowledgement, production controls and precise paused-action feedback, plus disabled-WebGL keyboard recovery. It verifies the development hook is absent. Set `BAC_BASE_URL` to a deployed game URL to run the same checks against hosting.

The browser projects and isolated production capture use Chromium SwiftShader
WebGL inside a bounded four-CPU container on the existing ten-CPU Docker engine; memory remains 4 GiB and player settings are unchanged.
Both1366×768 and 1920×1080 run sequentially. Optional development smoke tests native
canvas selection, right-click movement reaching the real engine.
Production smoke separately tests the bundled functional path above. Genuine
disabled-WebGL guidance, focus and keyboard Retry remain at both sizes. The
separate accelerated match uses normal engine/opponent ticks to an actual
outcome and native result restart; production is already exercised by the
production smoke, so repeated purchases were removed from that match case.

**Coverage deliberately deleted in #528:** menu/help/settings/persistence and
fullscreen tours, control-hint toggling, paused-dialog selection retention,
wheel/resize and menu-reset variants; repeated production/diagnostic/manual
and pause-restart observations; the generic scripted headless victory. Existing
fast settings/camera/loop rules and optional feature diagnostics remain where
present. They do not prove these deleted native paths work. No additional
real-time soak, diagnostic corpus or generic screenshot tour enters the gate.

The required production and selected accelerated complete-match browser commands together have a 600-second wall-time budget **per verified revision**, including browser/server startup. A slow run fails visibly with all evidence preserved; the budget does not make skipped or truncated checks pass. Actual-main build/equivalence and hosted release observations remain additional work; equivalent actual-main builds inherit the exact candidate tests explicitly. Detailed case timing is available with `--reporter=json`; the maintainer records command timings in its exact-revision result.

To rank browser cases by cumulative time across their attempts, save a
Playwright JSON report and pass it to the local timing summary:

```sh
PLAYWRIGHT_JSON_OUTPUT_NAME=output/browser-timing.json pnpm test:browser --reporter=json
node scripts/browser-fixture-timing.mjs output/browser-timing.json
```

Each row identifies the case and project and shows retries and attempt outcomes.
The total measures test attempts, including their hooks and fixtures. It does
not measure browser-server startup or wall time across parallel workers. Read
the original report for failure details. A successful summary means the report
was read successfully. The test outcomes and report-level error count remain
visible in the output.

Use `pnpm test:browser:feature tests/browser/sniper-tower.spec.ts` (or another explicit file) for focused rendering/input diagnosis. These remaining feature scenarios are no longer all run on every PR. Add fast unit/simulation tests for rules and boundary cases, and use browser coverage for native input, pixels, integration and accessibility. A new feature still needs relevant play/render evidence at both sizes; a small smoke run alone does not establish feature correctness.

### Camera readiness before native clicks

Development-only `screenPoint()` measurements describe the last drawn camera.
After native minimap movement or wheel input, wait for `viewDrawn()` before
calculating a pointer target. Use the normal ten-second assertion deadline;
an unchanged coordinate read or a fixed sleep does not establish readiness.
For wheel input, first assert the exact zoom expected from the delivered steps,
including its clamp, then wait for the completed render. Preserve native clicks,
pixel/target assertions, both viewport sizes and existing scenario deadlines.
`drawn-view.spec.ts` checks pending input and rendered camera-bound no-ops;
`sniper-tower.spec.ts` applies the wait before measuring either rifle target.

### Resume, then a click on the battlefield

After a click on Resume the pause banner stays on screen until the next panel
update. At 1366×768 it covers the middle of the canvas, so a native click made
straight away lands on the banner and never reaches the game (#309, #454, #459,
#564). Use `resumeMatch(page)` from `tests/browser/match-controls.ts`: it clicks
Resume and waits for the banner's real hidden state and a drawn view, not for a
fixed delay.

For a native click on the battlefield use `clickCanvasAt(page, point)` from
`tests/browser/canvas-input.ts`. It checks which element is on top at that point.
If something other than the canvas would receive the click, it fails naming that
element (for example `#paused-banner`) and attaches the details to the test,
instead of a later unrelated assertion failing. The click itself stays a real
`page.mouse.click`: do not force it through an overlay, hide the banner or add a
sleep to make a test pass. Use the helper only for intended canvas input;
controls, dialogs and keyboard paths keep their own locators.
`canvas-input.spec.ts` shows one deliberate interception and the normal
Resume-to-canvas path. Specs that have not moved to the helpers yet may still
click straight after Resume.

### Deterministic stepping

Real-time browser checks advance the simulation from frame time. For scenarios that need game time to pass, the development hook `window.__BAC__.advance(ticks)` runs exactly `ticks` simulation ticks through the same per-tick path as normal play (opponent commands, command validation, and system order) and returns `{ advanced, tick, outcome }`.

- `ticks` must be an integer from 1 to 12000 (ten minutes of game time); other values throw `RangeError` without changing state.
- Before the match starts it advances nothing.
- While paused it still advances. Pause stops only the real-time clock, so a test can pause and then step an exact number of ticks.
- It stops at the tick where the match ends and advances nothing afterwards.

Use it for deterministic integration checks; it does not measure real-time pacing. `tests/browser/complete-match.spec.ts` issues native production controls, pauses, advances normal engine/opponent ticks to an actual outcome, and restarts through the result screen. `tests/unit/match-loop.test.ts` checks frame/stepping state identity and all start, pause, visibility, input and end boundaries without booting WebGL. Like the rest of `__BAC__`, the hook exists only in development builds; `pnpm test:production` asserts it is absent.

`pnpm test:match` runs the accelerated complete-match browser check. It reaches a real engine outcome using the development hook, then tests the actual result screen and native restart. Gameplay/shared-contract/build changes still require it, with a nonempty passing report. It is not evidence that a human played the match at real-time speed. `pnpm test:soak` retains the longer native real-time autoplay scenario as an explicit diagnostic; allow several minutes when choosing it. Both commands accept `--list`.

The autoplay helper gives each real pointer action up to ten seconds to become visible, enabled and stable, including software-rendered frame delays. It returns without a click only when the match result appears or the control becomes unavailable; an unexpected obstruction or other error still fails. Changes or renames to this helper or its regression require additional control review and a complete-match check. A moving-button regression verifies that it waits for a finite layout transition and delivers one trusted click. The maintainer also doubled assertion limits and the optional soak deadline to 24 minutes. Its fixed waits, loop bounds and gameplay conditions remain unchanged.

The Field manual shows the build revision and can download a diagnostic JSON with the current snapshot and up to 200 recent accepted commands. Review it before attaching it to a bug report. The file supports investigation and trusted snapshot continuation; it is not a complete match replay or a validated upload format.

Maintainers run the complete suite in isolated local containers on their own machine. GitHub's required `validate` check verifies a maintainer receipt for the exact current PR head, base, and merge candidate; contributor-reported checks do not replace it. The small routine browser suite preserves both sizes. See [the maintainer workflow](maintainer-workflow.md) for the review loop and evidence format.

The local publisher validates the merged `main` build again, publishes that exact artifact, verifies the deployed revision and hosted browser behavior, and takes a real browser screenshot for the [production gallery](production-history.md). Persistent release state preserves freezes and quarantines, while independently healthy main permits integration during release-only recovery and prevents a quarantined revision from being republished. The gallery is protected repository history. Detailed local logs, sources, and artifacts are retained under the maintainer's ignored `output/maintainer` directory; safe retention removes obsolete reinstallable dependencies and successful build copies. GitHub does not rerun the expensive suite or store duplicate game builds on each push.

Screenshots, traces, and browser reports are local artifacts under `output/playwright/`, `test-results/`, and `playwright-report/`. Attach useful evidence to your PR; these directories are excluded from version control. Curated documentation images belong in `docs/images/`.

## Skirmish opening diagnostics

Compare Standard, Economy and Armored Defense with the same battlefield,
seed, duration and opponent difficulty:

```sh
pnpm exec tsx packages/testing/src/opening-diagnostics.ts verdant-divide 2026 120 normal
```

The report runs the existing opponent for both sides. It records each side's
starting credits, first resource delivery, first completed production and
first observed enemy entity. Milestones use the state tick after completion
and are `null` if not reached. An enemy already observed at the start is
recorded at tick zero. The final battlefield reveal does not count as contact.

These are opening-tempo observations for the specified inputs, not a balance
verdict or a performance benchmark. Use a whole duration from 0 to 600 seconds
and an unsigned 32-bit decimal seed. Naval Warfare maps are outside this tool's
Skirmish scope.

## Performance work

`pnpm benchmark` begins with approximately 200 mobile units and runs 1,000 simulation ticks with active combat. Its JSON output includes elapsed time, runtime version, remaining unit count, and state hash. Combat reduces the population during the workload.

`pnpm benchmark:group-move [battlefield] [seed] [minutes]` plays an AI-vs-AI skirmish (default Verdant Divide, seed 2026, 12 minutes) and times every tick. Its JSON output lists the five slowest ticks with the move orders they applied, the median and 99th-percentile tick, and 15 replays of the slowest tick restored from a snapshot (#345).

Compare before and after on the same machine, runtime, and workload. Include enough measurements to support the claimed improvement and account for changes in behavior. A timing recorded on another computer is not a universal pass/fail threshold.

## Before requesting review

Run `pnpm check` and the browser checks relevant to your change. Inspect screenshots for clipping, unreadable controls, and missing feedback. Play the affected interaction and check a complete match when your change can alter the economy, combat, navigation, or outcome. Record any check you could not run and the reason.

## Earlier duplicate browser removal (#110)

This table records the earlier reduction. The #528 routine gate described above
further narrows its retained browser observations; those historical replacements
are not a claim that every listed path still runs routinely.

| Removed browser cases                                                       | Replacement or retained evidence                                                                                                                                                                          |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Three deterministic scenarios, including invalid inputs and state identity  | Fast `tests/unit/match-loop.test.ts`; existing engine replay/outcome scenarios; accelerated browser end/reset                                                                                             |
| Eleven separate menu/settings cases                                         | One native smoke journey per size plus settings/storage unit tests; late dialog-close, pause-panel fullscreen, result-to-menu and exact pan-speed browser variants removed rather than claimed equivalent |
| Standalone skirmish and portrait scenarios                                  | Native selection/orders/portrait/pause/reset journey; production portrait long-task check and production queue/feedback checks; per-kind/team pixel fingerprints and post-restart pixel identity removed  |
| Three rejected/lost context reload variants and duplicate supported startup | Direct factory boundary unit tests; real disabled-WebGL keyboard Retry and production WebGL smoke                                                                                                         |

The standalone real-time movement/production waits and secondary menu return paths are no longer routine regressions. This is an intentional coverage reduction authorized by the maintainer. The optional real-time soak can investigate frame/pacing failures. Focused feature tests remain available; they are not represented as having run unless explicitly recorded.

### First-selection performance evidence

The explicit production-performance diagnostic uses the maintainer-authorized 800ms long-task guard (previously 400ms) for the first portrait selection; functional production smoke checks the portrait independently. It waits for document fonts and two animation frames before opening that observation window; it does not select or warm the portrait first. The existing native journey still exercises immediate startup controls. This guard measures selection after the initial scene settles, not overlapping cold-start performance or a cross-machine benchmark. Each run attaches the raw bounded long-task observations before asserting the current threshold. Startup overlap was previously indistinguishable from portrait work in that measurement. A passing run alone does not explain an earlier failure.

### Portrait and live-capture recovery

Baked portraits prepare one small CPU crop per immutable image/rectangle, shared by production tiles, selection and the Almanac. A different image, source URL or region gets a new crop; mutable canvas sources remain fresh. This avoids re-copying a large animation sheet on a later selection, but is not a claim that it explains every long task. The <800 ms selection guard and raw timing evidence remain in the explicit diagnostic; routine required checks retain functional selection coverage.

The production gallery waits for at least one second of genuine simulation-clock progress before capture. It still verifies the full live revision, fonts, absence of the development hook and page errors. The former three-second condition exceeded the former 30-second wait on both rejected and previous verified builds under isolated software rendering. The current capture wait is 60 seconds; simulation speed and gameplay are unchanged; no clock, frame, source or rendering hook is used to stage production history.

## Removed redundant headless match repetitions

The maintainer requested removal of low-value test CPU work in #523. A passing
baseline on the pinned two-CPU maintainer image confirmed all 119 cases in
`opponent.test.ts` and `supply-drops.test.ts` before this cleanup.

- Removed the 12 supply-drop cases that ran two generic match scripts over six
  seeds and asserted only outcome, elapsed ticks and production. They never
  asserted supply-drop placement, capture, rewards or events. The targeted
  seed/site/parity/mirror, announcement/landing/expiry, capture/payment,
  real-computer-match site and snapshot-continuation cases remain.
- Removed the second generic headless skirmish that checked only any outcome
  after tick 1,800. The stronger scripted player victory still checks the
  economy and surviving an enemy Base Blast; the required accelerated browser
  check still reaches an actual outcome and exercises native restart.

This intentionally drops six-seed generic outcome sampling and that second
AI-versus-AI/forced-HQ-attack script. The retained checks are not identical
coverage. No test deadline, gameplay tick, retry, required command, browser
size, diagnostic, recovery record or production assertion is changed.

The 13 removed cases took 7.212 seconds of summed case time in the focused
baseline (119 cases passed). This is a local measurement, not CPU time or a
promise about total review speed; browser verification and independent
actual-main checks are additional work. Compare the same two suites, runtime,
container limits and workload when measuring the result.

## Major CPU audit (#528)

The maintainer requested a broad reduction after the initial13-case cleanup in
#523. The verified 5d4a8885 baseline used 159 files/2118 passing headless tests and
304s across required browser commands, including startup. A full JSON baseline
also records individual case times and Linux cumulative child user+system CPU
ticks on the pinned image with 2CPU/4GiB limits. Final measurements are recorded
on #528 rather than promising a speedup before verification.

The browser reductions above remove repeated native work while retaining both
sizes, actual WebGL and disabled-WebGL recovery, native canvas orders, bundled
selection/production/paused rejection, exact revision/asset checks, and an actual
engine outcome/native result restart. The600s ceiling, retries, commands,
credentials, publishing target and failure/quarantine history are unchanged.

### Broad scenario removals and focused boundaries

The second #528 change removes82 more executed rows across scenario files,
three extra-map AI-mine repetitions and the nonexecuting 16+16-crowd TODO. Together
with the generic victory removed in the first step, this retires 86 old executed
cases from the 2118-case baseline. Three tiny kind-validation, immutable-table
and diagnostic-metadata guards are extracted from the larger deleted cases,
for a net reduction of 83 executed cases. The known 16+16 enclosure limitation was still
unresolved then; deleting its empty TODO was not a bug fix. #228 later added
executing 16-unit and 16 + 16 crowd scenarios with its fix.

Removed groups include fixed-winner Tank/aircraft/Helicopter/Iron Dome and
Heavy Harvester balance trials; a frozen copy of every unit's old statistics;
repeated Normal/Hard/default-map AI whole matches; long generic snapshot/replay
timelines in feature wrappers; and duplicated 30-recruit saturation runs. The
canonical replay and focused command/ownership/affordability/reservation,
collision/target/visibility, actual damage/shield/overflow, schedule/outcome and
valid/corrupt snapshot boundaries remain. Complete autonomous Naval assaults,
fixed battle winners, seed/map/difficulty cross products and long feature
continuation samples are intentionally no longer routine regressions. This is
reduced coverage, not a proof that the retained tests detect every same defect.

The raid-target pivot, Normal-vs-Hard mine admission and difficulty migration
now use direct decision/restore fixtures with meaningful positive and negative
controls. MatchLoop stopping uses a real one-tick terminal boundary instead of
replaying another full match. Copper Spring's later-site region/mirror matrix
checks the pure seeded selector instead of stepping a world for every pair;
the map's actual first-drop and restore checks and the default scheduler's
actual tick/landing wiring remain. Duplicate native Pause clicks are removed
from development and accelerated-match setup; production still verifies native
Pause and rejected production, while fast loop tests pin freeze/stop semantics.

Expensive distinct regressions remain, including blocked production exits
preventing premature Survival victory, the random-map terrain-clearing/supply
catalogue/save repair, and observed-vs-hidden targeting boundaries. Geometry,
replay, save validation, production accounting and ownership assertions are not
replaced with empty mocks or command-success-only checks.

When adding a test, identify its unique failure signal. Prefer a small legal
command/decision fixture or a staged boundary over replaying minutes before
checking a boolean. Avoid pinning an unrelated catalogue of unit statistics or
repeating a fixed-winner battle for every seed/owner/difficulty. Add a whole
match only when the integration failure cannot be demonstrated by a focused
scenario. Feature-specific native rendering diagnostics remain available for
actual UI changes; they are not silently part of every routine gate.

## Follow-up audit (#551)

The maintainer requested another pass over the remaining suite after #528.
This removes 51 executed cases in 27 files: calibrated Medic/Turret/Sniper
Tower battle winners and kill deadlines; copied aircraft/armor/label/price
catalogues; nonempty prose command tables; generic feature-by-feature
replay/continuation copies; four full scheduler/capture/expiry matches around
the presentation reducer; recorded crate PRNG sequences and repeated
multi-seed schedule runs; pathfinding across all 370 crate sites; and the
attacker/target/offset/256-angle visibility sweep. Unused test helpers and
prose tables are removed with them.

This deliberately loses those fixed-balance, full-region path fairness,
exhaustive visibility and feature-specific generic continuation samples.
The retained tests do not have identical coverage. Keep the canonical replay,
actual scheduled-command save continuation, invalid/legacy save boundaries,
stateful lockout/wreck/airstrike/passage-cache restoration, direct fog and
minimum-sight validation, actual crate announcement/capture/payment, and
focused healing/damage/range/collision/ownership/spending checks. Survival
blocked exits and generated-map terrain-clearing/save regressions remain.
The optional native feature diagnostics and all required browser commands
and sizes are unchanged. No runtime rules, test ceilings or retries change.

Use the measured before/after report on #551 for this pass. Earlier #528
measurements used an older source revision and are not a comparable baseline
for the follow-up. Removing tests is not a fix for a previously recorded
failure and cannot clear integration or release quarantine.

## Remaining matrix and simulation cleanup (#561)

The maintainer requested a further broad audit after #551. This removes repeated
AI opening symmetry runs, a complete Survival production-order catalogue,
calibrated drone interception/economy balance trials, generic per-feature
continuations, manually copied targeting/damage catalogues and exact prose pins.
The full-map reconstruction of the crate region and distribution sampling are
removed; concrete legal/illegal site boundaries and actual announcement,
expiry, next announcement, capture and payment checks remain.

Exhaustive Turret sprite scanning is reduced from sixteen headings to four
cardinal headings, while the exact reviewed missed pixel, clear-ground negative
and closer-unit priority remain. Crowd-kind repetition keeps infantry, heavy
unit radius and harvesting representatives, with the existing 10+10 crowd,
separate-order and following-entity regressions. Stat/price presentation samples
keep their ordinary, harvest and impact-drone branches. Random topology sampling
uses the ten existing boundary/representative seeds rather than an additional
110 adjacent seeds. These samples intentionally provide less coverage.

Fresh save/load still checks every map and mode, including the smaller-map
default-rally regression. Its repeated generic progress-and-continue runs are
removed. Scheduled-command continuation, stateful feature restoration, corrupt
and legacy saves, real fog/ownership/spending/damage/collision checks, canonical
replay, Survival blocked exits and random-map terrain-clearing/save repair
remain. Match-summary tests now stage distinct counters directly instead of
playing unrelated production and combat before reading a pure reducer.

Required browser commands, both sizes, accelerated real outcomes, deadlines,
retries and recovery records are unchanged. No gameplay code changes. The local
before/after report on #561 measures this exact revision on the same pinned
2CPU/4GiB image; it is separate from browser, integration and publication costs.

## Seven-minute maintainer path (policy 5)

See [the workflow](seven-minute-workflow.md) for the end-to-end target and explicit reductions. Required browser work is built-production native controls plus disabled-WebGL recovery at 1366×768 and 1920×1080, followed by the accelerated complete match when policy selects it. Development smoke is an optional diagnostic. Production screenshots now come from the same verified hosted sessions, not an extra browser tour.

Removed workloads: two recon full-AI matches, two territory experiment runs, one general four-seed random-map AI run, and three sniper screenshot-only cases per viewport. Focused functional sniper cases and fast boundary tests remain. This reduces broad integration/visual sampling; it does not provide identical coverage with fewer tests. Actual-main verification records whether tests ran fresh or were inherited from the identical tested candidate after a fresh build/equivalence proof. Historical failures are preserved.

## Removed browser cases that a faster check already pins (#569)

Seven browser cases and one whole spec file were removed, each only where a
headless or unit test asserts the same rule. Two renamed titles now match what
their cases assert.

| Removed                                                                                 | Where the behaviour is still checked                                                                                                           |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `harvester-payout.spec.ts` (whole file)                                                 | `return-cargo.spec.ts` still finds the "+35" payout label in the real page                                                                     |
| `production-queue-eta.spec.ts`: blocked exits do not promise later completion           | `tests/unit/production-queue-eta.test.ts`                                                                                                      |
| `iron-dome.spec.ts`: one shot destroys an Aircraft and ignores ground units             | `iron-dome.test.ts` (Aircraft kill, ground ignored, reload)                                                                                    |
| `iron-dome.spec.ts`: without a dome all three missiles land                             | `iron-dome.test.ts`: "lets every missile through when there is no dome"                                                                        |
| `iron-dome.spec.ts`: the plane is shot down before any missile lands                    | `iron-dome.test.ts`: whole-plane kill before release, reload starts at the shot                                                                |
| `iron-dome.spec.ts`: a missile already released when the plane is shot down still lands | `iron-dome-ordering.test.ts`; the kept staged capture "the plane shot down while a released missile is still falling" also asserts the landing |
| `harvester-price.spec.ts`: the Almanac explains the escalating price                    | `tests/unit/harvester-price-text.test.ts`; the first case still checks the live button price                                                   |
| `airstrike.spec.ts`: a strike queued immediately before a paused execution tick         | New headless test "applies a strike queued on the current tick on the next step, from that tick" in `packages/testing/src/airstrikes.test.ts`  |

The two staged Iron Dome capture cases stay on purpose: they are the only
real-renderer evidence of an interception. The `trenches` and `grenadier` cases
keep every assertion; only their titles changed, because they claimed credit
deduction, movement blocking and blast pixels that the cases never check.

The removed cases summed about 139 seconds of measured case time in a local
before-and-after run with both browser sizes. That is a local measurement, not
CPU time or a promise about review speed. The `grenadier.spec.ts` case timed out
on unmodified `main` in the same run, so it is a separate, existing problem that
this change does not claim to fix.

### Bounded mixed-army building-edge fixture

The retained building-edge suite tests every current ground-combat kind with
its per-kind three-unit cases. Its separate mixed-army case uses the original
eight-unit composition explicitly, preserving the same unique-tile, adjacency
and idle assertions. Adding a recruit no longer silently changes that case's
army size. This intentionally stops the mixed case from sampling every future
kind in one growing army; it does not remove the per-kind coverage.

An isolated ninth-existing-Sentinel comparison on verified main `6ee62c31`
reproduced the HQ-edge failure independently of a new unit. Partial crowd fix
#628 makes that ninth unit idle later, but the 240-tick and distinct-tile
criteria still fail. That gameplay limitation remains open on #228; bounding
this fixture is not a movement fix or a passing claim for the nine-unit case.
The executing 16-unit and two-wave crowd regressions remain unchanged.

## Retained slow regressions under parallel load

Two retained regressions exceeded the ten-second case limit in full
`pnpm test` runs on a 16-thread Windows machine, where Vitest runs many
workers at once. The Survival blocked-exit case took 11.3–12.1 s in all three
runs (5.1 s alone), and the random-map Bulldozer supply-schedule case took
9.0–10.2 s (4.4 s alone), timing out once. Both keep every assertion:

- The Survival case blocks the 72 headquarters exit tiles with passive Walls
  instead of Turrets. Turrets scanning for targets every tick, not blocked
  production, made the case expensive.
- The random-map case runs once per owner, and the tampered-catalogue and
  fixed-map checks are a separate case. Both owners' clear-while-announced
  scenarios start from one match stepped to the second announcement and
  copied with `structuredClone`. The copy keeps the live in-memory state; it
  does not go through serialize/restore, the path the case checks. The
  engine's only identity-keyed cache (`allExplored`) does not depend on
  terrain.

In three full runs on the same machine afterwards, nothing failed. The Survival
case took 4.3–4.5 s (2.0 s alone), and the two owner cases took 4.8–4.9 s and
3.7–4.1 s (2.2 s and 1.8 s alone). Allowing production to spawn onto blocked
exit tiles still fails the Survival case, and recomputing a random map's
catalogue from current terrain still fails both owner cases. These are local
measurements, not CPU time or a promise about the maintainer image.

## Replay fixture workload reduction (#933)

File verification keeps one genuinely completed Live Sight Skirmish recording, serializes/parses it and replays it to the exact end tick/outcome/hash, including Live Sight after rewind. Parser size/version/rules/settings/command/scheduling and refused/edited-order checks remain. Two additional full AI matches and three duplicate full replay passes are removed. A synthetic Survival fixture directly crosses the recorder checkpoint interval and verifies file metadata and Classic defaults; it is not a real completed Survival replay. Natural Survival full-file end-to-end coverage and the separate Classic full-file play are intentionally dropped.

The separate replay-engine suite retains its existing Hard/Survival/Naval reconstruction, rewind, corrupt-order, playback/seek/pause/dialog assertions; its capture stops one tick after the second checkpoint (1201 instead of1500), dropping299 extra ticks per capture/play. No timeout, worker, retry, runtime or required command changes. Compare exact same-image required-run stage/file wall reports; concurrent file times are not additive CPU time and fewer workloads do not by themselves prove a seven-minute end-to-end delivery.

### Bounded crowd-arrival fixtures

Positive crowd-arrival cases stop simulation when their units become idle, within the original800/600/900/1500/3000-tick maxima. All28 cases, idle/destination/reach assertions and40-tick position/facing stability checks remain. The first wave is already idle before wave two starts. Fixed snapshot continuation1500+1500, timed combat250/300, initial command tick,39-tick stagger and the distinct600-tick exact-reach traveller case remain unchanged.

This removes long post-success idle/late-weather horizons from the positive arrival fixtures and changes the first-wave setup from an absolute800-tick start. It is a coverage reduction, not an identical soak test. Compare required-log per-file wall times cautiously because Vitest workers overlap and provider/resource conditions vary; do not add them as CPU or claim a whole-suite speedup from one file.

Guard smoke test (clean).
