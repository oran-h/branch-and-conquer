import { performance } from "node:perf_hooks";
import { SkirmishOpponent } from "@bac/computer-ai";
import {
  createGame,
  hashState,
  restore,
  serialize,
  step,
  submitCommand,
} from "@bac/simulation";
import type { BattlefieldId, GameCommand } from "@bac/shared";

/**
 * #345: an AI-vs-AI skirmish timing every tick. Group attack-moves across the
 * map are the slow ticks, so it lists the slowest ticks with the move orders
 * they applied, then restores the slowest one from a snapshot and replays it.
 *
 *   pnpm benchmark:group-move [battlefield] [seed] [minutes]
 */
const battlefield = (process.argv[2] ?? "verdant-divide") as BattlefieldId;
const seed = Number(process.argv[3] ?? 2026);
const minutes = Number(process.argv[4] ?? 12);

const state = createGame(seed, battlefield);
const ai = new SkirmishOpponent();
const times: number[] = [];
const slowest: { tick: number; ms: number; moves: string }[] = [];
let worst = { ms: -1, snapshot: "" };
const describe = (commands: GameCommand[]) =>
  commands
    .filter((c) => c.type === "move" || c.type === "attack-move")
    .map(
      (c) =>
        `p${c.playerId} ${c.type} ${"entityIds" in c ? c.entityIds.length : 0}`,
    )
    .join(", ");

for (let t = 0; t < minutes * 60 * 20 && state.outcome === "playing"; t++) {
  const commands: GameCommand[] = [];
  for (const playerId of [0, 1] as const)
    for (const command of ai.commands(state, playerId)) {
      commands.push(command);
      submitCommand(state, command);
    }
  const before = serialize(state);
  const start = performance.now();
  step(state);
  const ms = performance.now() - start;
  times.push(ms);
  if (ms > worst.ms) worst = { ms, snapshot: before };
  slowest.push({
    tick: state.tick - 1,
    ms: Math.round(ms * 10) / 10,
    moves: describe(commands),
  });
  slowest.sort((a, b) => b.ms - a.ms);
  slowest.length = Math.min(slowest.length, 5);
}

const sorted = [...times].sort((a, b) => a - b);
const percentile = (p: number) =>
  Math.round(sorted[Math.floor((sorted.length - 1) * p)]! * 100) / 100;
// One untimed warm-up replay, so the first timed one is not a cold run.
step(restore(worst.snapshot));
const replays = Array.from({ length: 15 }, () => {
  const copy = restore(worst.snapshot);
  const start = performance.now();
  step(copy);
  return Math.round((performance.now() - start) * 10) / 10;
});
console.log(
  JSON.stringify(
    {
      battlefield,
      seed,
      ticks: state.tick,
      outcome: state.outcome,
      hash: hashState(state),
      medianMs: percentile(0.5),
      p99Ms: percentile(0.99),
      slowest,
      slowestTickReplaysMs: replays,
      node: process.version,
    },
    null,
    2,
  ),
);
