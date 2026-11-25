# Seven-minute ready-PR target

A typical ready PR should take about **420 seconds from maintainer selection to verified production and gallery**. This is a planning target, not a forced timeout or permission to approve incomplete work. Large features, conflicts, repairs, provider outages and new execution controls can take longer. Keep oldest actionable work first; name and @mention the next actor whenever work waits.

## Routine path

1. Read the complete current diff, issue, acceptance criteria and discussion. Reuse complete unchanged discussion snapshots. Identify correctness blockers before expensive verification.
2. Run exact-candidate checks once: typecheck, lint, formatting, unit tests, static build, history/control tests, built-production browser journey at both sizes and an accelerated complete match when policy selects it. Inspect relevant actual captures. Run one focused changed-feature scenario only when existing exact evidence leaves a concrete gap.
3. Submit the review and unedited receipt, then wait for both current GitHub gates. Student work still needs native approval and resolved conversations. Maintainer maintenance still needs the separate control review.
4. After guarded merge, compare the actual source tree with the tested tree. Build the actual main revision in isolation. Reuse candidate tests only with the recorded exact merge binding, unchanged policy/harness/image, intact logs/build/match evidence and equivalent output. Normalize only the two expected full revision strings and unique Vite JS/CSS hash names. Changed code, assets, metadata, file inventory, ambiguous names or missing proof require full verification. `verify-main --fresh` forces the full suite. Quarantines and deliberate holds remain enforced.
5. Publish each ordinary verified merge immediately; the target includes its live game and gallery before selecting the next PR. Release-only recovery can remain independent of healthy integration, with the delay recorded as an exception. Verify all hosted static bytes. In two fresh Chromium sessions, one per required size, verify browser-requested bytes and run native production controls. Capture the actual large-view starting game in that same session. Archive only after both sessions pass. Asset-convergence retries never retry functional failures on verified bytes. Capture/archive recovery stays pinned and does not redeploy.

## Explicit coverage reductions

- Development smoke becomes an optional `pnpm test:browser` diagnostic. Routine native order acknowledgement runs against the built bundle; this does not retain the development hook's direct selected-ID/order-state assertions. Simulation tests cover rules separately.
- Hosted disabled-WebGL recovery is not repeated after the identical tested bundle passed it locally. Both live native journeys and real WebGL remain.
- Six sniper screenshot-only cases are deleted; four functional cases across the two sizes remain.
- Two 9,000-tick recon AI matches, two paired territory experiment workloads and one four-seed 600-tick general AI workload are deleted. Focused recon budgeting/legality, territory boundaries, map topology, snapshot rejection, replay and complete-match coverage remain. `pnpm experiment:territory` remains an explicit measurement.
- The full candidate suite is not repeated for an actual-main tree/build proven equivalent. Actual-main evidence explicitly records inherited checks and their origin, rather than claiming fresh tests.

## Container resources

Use four CPUs per sequential verification container on the existing ten-CPU engine, with the existing 4 GiB memory limit, image, network separation and filesystem/credential isolation. A matched local rehearsal of the combined browser path took 87 seconds at two CPUs and 53 seconds at four (three bootstrap attempts in each, including a preview startup miss). This is one workload observation, not a cross-machine guarantee. It adds no service or spending.

## Measurement and exceptions

Record candidate verification, focused observations, review/gate wait, actual-main build/equivalence, deployment/hosted verification and archive separately. Count failed harness attempts and coordination in elapsed time. Record the real first-selection-to-live duration; do not present summed test commands as end-to-end latency. Before this change, successful candidate checks had a 277-second median, actual-main checks 274 seconds and publication 207 seconds, with additional feature/review work. The seven-minute target is unverified until a representative PR completes the new path. Update this document with measured results and limits.

Do not add generic screenshot tours or run the whole feature diagnostic corpus for every PR. A concrete changed-behavior question can justify additional work. Never hide failed evidence or clear failed-main/release recovery history to meet the target.
