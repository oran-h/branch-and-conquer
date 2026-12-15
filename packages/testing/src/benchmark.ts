import { performance } from "node:perf_hooks";
import {
  createGame,
  hashState,
  spawnEntity,
  updateTerritory,
} from "@bac/simulation";
import { tileCenter } from "@bac/content";
import { advance } from "./index";
const state = createGame();
state.entities = state.entities.filter((e) => e.kind === "headquarters");
for (let i = 0; i < 200; i++)
  spawnEntity(
    state,
    "soldier",
    i % 2 === 0 ? 0 : 1,
    tileCenter(9 + (i % 20), 5 + Math.floor(i / 20)),
  );
const start = performance.now();
advance(state, 1000);
const elapsedMs = Math.round(performance.now() - start);
// Territory (#365): 100 direct updates on the final state, so the cost of
// the border system alone can be compared on the same workload.
const territoryStart = performance.now();
for (let i = 0; i < 100; i++) updateTerritory(state);
const territoryUpdateMs =
  Math.round(((performance.now() - territoryStart) / 100) * 1000) / 1000;
console.log(
  JSON.stringify(
    {
      unitsAtStart: 200,
      ticks: state.tick,
      elapsedMs,
      territoryUpdateMs,
      unitsAtEnd: state.entities.length - 2,
      hash: hashState(state),
      node: process.version,
    },
    null,
    2,
  ),
);
