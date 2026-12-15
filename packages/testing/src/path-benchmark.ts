// Pathfinding workload for `pnpm benchmark:paths`: path searches between
// fixed pairs of open tiles, then units crossing the map. The pairs come from
// a fixed-seed generator, so every run measures the same work.
import { performance } from "node:perf_hooks";
import {
  createGame,
  findPath,
  findRoute,
  hashState,
  spawnEntity,
  step,
  submitCommand,
  walkable,
} from "@bac/simulation";
import { DEFINITIONS, tileCenter } from "@bac/content";

const state = createGame();
state.entities = state.entities.filter((e) => e.kind === "headquarters");
const { width, height } = state.map;
let seed = 12345;
const next = (n: number) => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed % n;
};
const open: [number, number][] = [];
for (let y = 0; y < height; y++)
  for (let x = 0; x < width; x++) if (walkable(state, x, y)) open.push([x, y]);
const pairs = Array.from(
  { length: 2000 },
  (): [[number, number], [number, number]] => [
    open[next(open.length)]!,
    open[next(open.length)]!,
  ],
);

let steps = 0;
const searchStart = performance.now();
for (const [[ax, ay], [bx, by]] of pairs)
  steps += findPath(state, tileCenter(ax, ay), tileCenter(bx, by)).length;
const searchMs = performance.now() - searchStart;

// The same searches, straightened into the routes units walk (#288), with a
// Sentinel's clearance.
let waypoints = 0;
const routeStart = performance.now();
for (const [[ax, ay], [bx, by]] of pairs)
  waypoints += findRoute(
    state,
    tileCenter(ax, ay),
    tileCenter(bx, by),
    DEFINITIONS.soldier.radius,
  ).length;
const routeMs = performance.now() - routeStart;

// 120 Sentinels of one side, so nobody fights, each walk to a random tile.
const units = Array.from({ length: 120 }, () => {
  const [x, y] = open[next(open.length)]!;
  return spawnEntity(state, "soldier", 0, tileCenter(x, y));
});
for (const unit of units) {
  const [x, y] = open[next(open.length)]!;
  submitCommand(state, {
    type: "move",
    entityIds: [unit.id],
    destination: tileCenter(x, y),
    playerId: unit.owner,
    tick: state.tick,
  });
}
const moveStart = performance.now();
for (let i = 0; i < 600; i++) step(state);
const moveMs = performance.now() - moveStart;

console.log(
  JSON.stringify({
    searches: pairs.length,
    pathSteps: steps,
    searchMs: Math.round(searchMs),
    routeWaypoints: waypoints,
    routeMs: Math.round(routeMs),
    movingUnits: units.length,
    ticks: 600,
    moveMs: Math.round(moveMs),
    hash: hashState(state),
    node: process.version,
  }),
);
