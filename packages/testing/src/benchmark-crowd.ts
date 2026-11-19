import { performance } from "node:perf_hooks";
import { hashState } from "@bac/simulation";
import { crowdMove } from "./crowd-scenarios";

// The #260 workload: 120 Sentinels walking to one tile through each other.
// Reports the median of several runs, because single runs vary by a few percent.
const RUNS = 5;
const runs: { elapsedMs: number; worstTickMs: number; hash: string }[] = [];
for (let run = 0; run < RUNS; run++) {
  const state = crowdMove.setup();
  let worst = 0;
  const start = performance.now();
  for (let i = 0; i < crowdMove.ticks; i++) {
    const tickStart = performance.now();
    crowdMove.tick(state);
    worst = Math.max(worst, performance.now() - tickStart);
  }
  runs.push({
    elapsedMs: performance.now() - start,
    worstTickMs: worst,
    hash: hashState(state),
  });
}
const median = (values: number[]) =>
  Math.round(values.sort((a, b) => a - b)[Math.floor(values.length / 2)]!);
const hashes = [...new Set(runs.map((r) => r.hash))];
console.log(
  JSON.stringify(
    {
      workload: "120 Sentinels, one move order, 600 ticks",
      runs: RUNS,
      medianElapsedMs: median(runs.map((r) => r.elapsedMs)),
      medianWorstTickMs: median(runs.map((r) => r.worstTickMs)),
      hash: hashes.length === 1 ? hashes[0] : hashes,
      node: process.version,
    },
    null,
    2,
  ),
);
