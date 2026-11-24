import { performance } from "node:perf_hooks";
import { hashState } from "@bac/simulation";
import { setSpatialIndexEnabled } from "../../simulation/src/spatial-index";
import { crowdMove, legalCrowd, type Scenario } from "./crowd-scenarios";

// The #260 workloads: 120 Sentinels walking to one tile through each other,
// as one owner (a stress case above the population limit) and as 60 per side.
// Reports the median of several runs, because single runs vary by a few percent.
const RUNS = 5;
// `--no-index` times the same workloads with a plain scan, to compare (#260).
const indexed = !process.argv.includes("--no-index");
setSpatialIndexEnabled(indexed);

const median = (values: number[]): number =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;

function measure(scenario: Scenario) {
  const runs: { elapsed: number; worst: number; p95: number; hash: string }[] =
    [];
  for (let run = 0; run < RUNS; run++) {
    const state = scenario.setup();
    const ticks: number[] = [];
    const start = performance.now();
    for (let i = 0; i < scenario.ticks; i++) {
      const tickStart = performance.now();
      scenario.tick(state);
      ticks.push(performance.now() - tickStart);
    }
    const elapsed = performance.now() - start;
    ticks.sort((a, b) => a - b);
    runs.push({
      elapsed,
      worst: ticks[ticks.length - 1]!,
      p95: ticks[Math.ceil(ticks.length * 0.95) - 1]!,
      hash: hashState(state),
    });
  }
  const hashes = [...new Set(runs.map((r) => r.hash))];
  return {
    workload: `${scenario.name}, ${scenario.ticks} ticks`,
    medianElapsedMs: Math.round(median(runs.map((r) => r.elapsed))),
    medianWorstTickMs: Math.round(median(runs.map((r) => r.worst))),
    medianP95TickMs: Number(median(runs.map((r) => r.p95)).toFixed(2)),
    hash: hashes.length === 1 ? hashes[0] : hashes,
  };
}

console.log(
  JSON.stringify(
    {
      runs: RUNS,
      spatialIndex: indexed,
      results: [measure(crowdMove), measure(legalCrowd)],
      node: process.version,
    },
    null,
    2,
  ),
);
