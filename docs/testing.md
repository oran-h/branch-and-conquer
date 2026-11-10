# Build and test your changes

Choose checks that demonstrate the behavior you changed, then record the commands and results in your PR. Passing automated checks should be supported by gameplay inspection when the change affects what a player sees or does.

## Commands

| Command                | Purpose                                                                          |
| ---------------------- | -------------------------------------------------------------------------------- |
| `pnpm check`           | Type checking, ESLint, formatting checks, simulation tests, and production build |
| `pnpm test`            | Run headless scenarios once                                                      |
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

## Browser flows

Install Chromium once before the first browser run:

```sh
pnpm exec playwright install chromium
pnpm test:browser
```

On Linux, `pnpm exec playwright install --with-deps chromium` also installs required system libraries. Browser checks use port 5173 and can start the development server automatically. If that port already serves this project, the checks can reuse it.

After a production build, run `pnpm test:production`. This starts Vite preview on port 4173 and tests the actual bundled assets at both desktop resolutions, including production controls, precise unavailable-action feedback, build information, issue links, diagnostic download, and restart. It verifies the development hook is absent. Set `BAC_BASE_URL` to a deployed game URL to run the same checks against hosting.

The development smoke checks cover match startup, canvas selection and orders, production, pause, help, restart, and unexpected JavaScript exceptions at 1366×768 and 1920×1080. They observe state through a development-only read-only hook; that hook is absent from production builds.

`pnpm test:match` runs the opt-in match through real controls and checks the outcome and result-screen restart. Allow several minutes for it to finish. Normal browser smoke runs skip this longer check. Use `pnpm test:match --list` to inspect the selected case without running it.

The Field manual shows the build revision and can download a diagnostic JSON with the current snapshot and up to 200 recent accepted commands. Review it before attaching it to a bug report. The file supports investigation and trusted snapshot continuation; it is not a complete match replay or a validated upload format.

Maintainers run the complete suite in isolated local containers through Codex desktop. GitHub's required `validate` check verifies a maintainer receipt for the exact current PR head, base, and merge candidate; student-reported checks do not replace it. The same browser sizes and assertions remain required. See [the maintainer workflow](maintainer-workflow.md) for the review loop and evidence format.

The local publisher validates the merged `main` build again, publishes that exact artifact, verifies the deployed revision, and takes a real browser screenshot for the [production gallery](production-history.md). The gallery is permanent repository history. Detailed local logs and artifacts are retained under the instructor's ignored `output/maintainer` directory. GitHub no longer reruns the expensive suite or stores duplicate game builds on each push.

Screenshots, traces, and browser reports are local artifacts under `output/playwright/`, `test-results/`, and `playwright-report/`. Attach useful evidence to your PR; these directories are excluded from version control. Curated documentation images belong in `docs/images/`.

## Performance work

`pnpm benchmark` begins with approximately 200 mobile units and runs 1,000 simulation ticks with active combat. Its JSON output includes elapsed time, runtime version, remaining unit count, and state hash. Combat reduces the population during the workload.

Compare before and after on the same machine, runtime, and workload. Include enough measurements to support the claimed improvement and account for changes in behavior. A timing recorded on another computer is not a universal pass/fail threshold.

## Before requesting review

Run `pnpm check` and the browser checks relevant to your change. Inspect screenshots for clipping, unreadable controls, and missing feedback. Play the affected interaction and check a complete match when your change can alter the economy, combat, navigation, or outcome. Record any check you could not run and the reason.
