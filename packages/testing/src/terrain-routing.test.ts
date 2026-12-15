import { describe, expect, it } from "vitest";
import { tileCenter } from "@bac/content";
import {
  TERRAIN_MUD,
  TERRAIN_OPEN,
  TERRAIN_SPARSE_FOREST,
  TILE,
  TICKS_PER_SECOND,
  type PlayerId,
  type Point,
} from "@bac/shared";
import { createGame, spawnEntity, step, submitCommand } from "@bac/simulation";
import { ARRIVAL_DISTANCE } from "../../simulation/src/systems/movement";

type Tile = readonly [number, number];

const units = [
  { kind: "soldier", owner: 0 },
  { kind: "soldier", owner: 1 },
  { kind: "tank", owner: 0 },
  { kind: "tank", owner: 1 },
] as const;

/** An isolated trip, with the same terrain and orders mirrored for Red. */
function travel(
  terrain: typeof TERRAIN_MUD | typeof TERRAIN_SPARSE_FOREST,
  rightEdge: number,
  kind: "soldier" | "tank",
  owner: PlayerId,
  start: Tile,
  destinations: readonly Tile[],
): { ticks: number; slowTicks: number } {
  const state = createGame();
  // Keep both HQs so the match runs, but remove traffic, combat and harvesting.
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.garrisons = [];
  state.map.terrain.fill(TERRAIN_OPEN);
  state.map.elevation?.fill(0);
  state.map.deposits = [];
  state.map.vantagePoints = [];
  const { width, height } = state.map;
  const mirrored = ([x, y]: Tile): Tile =>
    owner === 0 ? [x, y] : [width - 1 - x, height - 1 - y];
  const point = (tile: Tile): Point => tileCenter(...mirrored(tile));
  for (let y = 24; y <= 26; y++) {
    for (let x = 14; x <= rightEdge; x++) {
      const [mx, my] = mirrored([x, y]);
      state.map.terrain[my * width + mx] = terrain;
    }
  }
  const unit = spawnEntity(state, kind, owner, point(start));
  for (const [index, destination] of destinations.entries()) {
    expect(
      submitCommand(state, {
        type: "move",
        playerId: owner,
        tick: 0,
        entityIds: [unit.id],
        destination: point(destination),
        queued: index > 0,
      }),
    ).toEqual({ ok: true });
  }
  const goal = point(destinations.at(-1)!);
  let slowTicks = 0;
  // Finish well before the first rain; a stuck unit must fail, not hang.
  for (let tick = 0; tick < 20 * TICKS_PER_SECOND; tick++) {
    const tile = Math.floor(unit.y / TILE) * width + Math.floor(unit.x / TILE);
    if (state.map.terrain[tile] === terrain) slowTicks++;
    step(state);
    if (unit.order.type === "idle") {
      expect(Math.hypot(unit.x - goal.x, unit.y - goal.y)).toBeLessThan(
        ARRIVAL_DISTANCE,
      );
      return { ticks: state.tick, slowTicks };
    }
  }
  throw new Error(`${kind} (owner ${owner}) did not reach its destination`);
}

describe("terrain-aware routing (#686)", () => {
  describe.each([
    { label: "mud", terrain: TERRAIN_MUD, rightEdge: 16 },
    { label: "sparse forest", terrain: TERRAIN_SPARSE_FOREST, rightEdge: 22 },
  ] as const)("$label", ({ terrain, rightEdge }) => {
    it.each(units)(
      "$kind (owner $owner) arrives no later than a known faster detour",
      ({ kind, owner }) => {
        const start: Tile = [12, 25];
        const end: Tile = [rightEdge + 2, 25];
        // A concrete reachable alternative, not a copy of the search algorithm.
        // Compare actual simulation ticks rather than a predicted path cost.
        const detour: Tile[] = [
          [13, 24],
          [14, 23],
          [rightEdge, 23],
          [rightEdge + 1, 24],
          end,
        ];
        const reference = travel(
          terrain,
          rightEdge,
          kind,
          owner,
          start,
          detour,
        );
        const automatic = travel(terrain, rightEdge, kind, owner, start, [end]);

        expect(
          automatic.ticks,
          `automatic: ${automatic.ticks} ticks; waypoint detour: ${reference.ticks} ticks`,
        ).toBeLessThanOrEqual(reference.ticks);
      },
    );
  });

  it.each(units)(
    "$kind (owner $owner) still crosses mud when the detour takes longer",
    ({ kind, owner }) => {
      const start: Tile = [13, 25];
      const end: Tile = [17, 25];
      const automatic = travel(TERRAIN_MUD, 16, kind, owner, start, [end]);
      const detour = travel(TERRAIN_MUD, 16, kind, owner, start, [
        [13, 24],
        [14, 23],
        [16, 23],
        [17, 24],
        end,
      ]);

      expect(automatic.slowTicks).toBeGreaterThan(0);
      expect(automatic.ticks).toBeLessThan(detour.ticks);
    },
  );
});
