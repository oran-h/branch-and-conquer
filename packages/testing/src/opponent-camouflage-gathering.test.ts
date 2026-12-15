import { describe, expect, it } from "vitest";
import {
  CAMOUFLAGE_GATHER_TICKS,
  DEFINITIONS,
  TERRAIN_FOREST,
  TERRAIN_ROCK,
  tileCenter,
} from "@bac/content";
import {
  CAMOUFLAGE_HOME_TILES,
  CAMOUFLAGE_TARGET_STOCK,
  MIN_FIGHTERS_FOR_CAMOUFLAGE,
  camouflageSpot,
  planCamouflageGathering,
} from "@bac/computer-ai";
import {
  createGame,
  distance,
  headquarters,
  observe,
  spawnEntity,
  step,
  submitCommand,
  tileOf,
} from "@bac/simulation";
import { TILE, type GameState, type PlayerId } from "@bac/shared";
import { OWNERS, home, view } from "./opponent-camouflage-helpers";

// Where the computer opponent gathers camouflage (#600): one idle Sentinel
// at a forest edge near home.

const RANGE = DEFINITIONS.soldier.weapon!.range;

function gather(
  state: GameState,
  owner: PlayerId,
  options: { busy?: number[]; threat?: boolean } = {},
) {
  const { seen, fighters, hq } = view(state, owner);
  return planCamouflageGathering(
    seen,
    owner,
    hq,
    fighters,
    new Set(options.busy ?? []),
    options.threat ?? false,
  );
}

/** Whether a tile or one of its neighbours is forest. */
function besideForest(state: GameState, x: number, y: number): boolean {
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++)
      if (
        state.map.terrain[(y + dy) * state.map.width + x + dx] ===
        TERRAIN_FOREST
      )
        return true;
  return false;
}

describe("where the opponent gathers camouflage (#600)", () => {
  it.each(OWNERS)(
    "sends its nearest idle home Sentinel to a forest edge near home (owner %i)",
    (owner) => {
      const { state, hq, sentinels } = home(owner);
      const spot = camouflageSpot(observe(state, owner), owner, hq)!;
      expect(spot).toBeDefined();
      expect(besideForest(state, spot.tileX, spot.tileY)).toBe(true);
      const target = tileCenter(spot.tileX, spot.tileY);
      expect(distance(target, hq)).toBeLessThanOrEqual(
        CAMOUFLAGE_HOME_TILES * TILE,
      );
      const [command, ...rest] = gather(state, owner);
      expect(rest).toEqual([]);
      const nearest = [...sentinels].sort(
        (a, b) => distance(a, target) - distance(b, target) || a.id - b.id,
      )[0]!;
      expect(command).toEqual({
        playerId: owner,
        tick: state.tick,
        type: "move",
        entityIds: [nearest.id],
        destination: target,
      });
      expect(submitCommand(state, command!)).toEqual({ ok: true });
    },
  );

  it.each(OWNERS)(
    "gathers a charge once its Sentinel stands there, and sends no second one (owner %i)",
    (owner) => {
      const { state } = home(owner);
      const [command] = gather(state, owner);
      submitCommand(state, command!);
      step(state);
      // On its way: no second gatherer.
      expect(gather(state, owner)).toEqual([]);
      const gatherer = state.entities.find(
        (e) => e.id === (command as { entityIds: number[] }).entityIds[0],
      )!;
      for (let i = 0; i < 400 && gatherer.order.type !== "idle"; i++)
        step(state);
      expect(gatherer.order.type).toBe("idle");
      // Standing there: still no second one, and the stock fills.
      expect(gather(state, owner)).toEqual([]);
      for (let i = 0; i < CAMOUFLAGE_GATHER_TICKS; i++) step(state);
      expect(state.players[owner].camouflage).toBe(1);
    },
  );

  it("sends nobody at its stock target, under threat, with too few fighters, or with every Sentinel busy", () => {
    const owner = 1;
    const { state, sentinels } = home(owner);
    expect(gather(state, owner)).toHaveLength(1);
    state.players[owner].camouflage = CAMOUFLAGE_TARGET_STOCK;
    expect(gather(state, owner)).toEqual([]);
    state.players[owner].camouflage = CAMOUFLAGE_TARGET_STOCK - 1;
    expect(gather(state, owner, { threat: true })).toEqual([]);
    expect(gather(state, owner, { busy: sentinels.map((e) => e.id) })).toEqual(
      [],
    );
    const few = home(owner, MIN_FIGHTERS_FOR_CAMOUFLAGE - 1);
    expect(gather(few.state, owner)).toEqual([]);
  });

  it("never sends a Sentinel that is fighting a seen enemy", () => {
    const owner = 1;
    const { state, sentinels } = home(owner, MIN_FIGHTERS_FOR_CAMOUFLAGE);
    for (const unit of sentinels)
      spawnEntity(state, "soldier", 0, { x: unit.x, y: unit.y + RANGE - 100 });
    expect(gather(state, owner)).toEqual([]);
  });

  it("counts a Sentinel as fighting once an enemy's edge is in its range", () => {
    const owner = 1;
    const { state, sentinels } = home(owner, MIN_FIGHTERS_FOR_CAMOUFLAGE);
    // Centres beyond the base range, edges within it.
    for (const unit of sentinels)
      spawnEntity(state, "soldier", 0, {
        x: unit.x,
        y: unit.y + RANGE + DEFINITIONS.soldier.radius / 2,
      });
    expect(gather(state, owner)).toEqual([]);
  });

  it.each(OWNERS)(
    "never dispatches a Sentinel that cannot reach the spot, decision after decision (owner %i)",
    (owner) => {
      const { state, sentinels } = home(owner);
      // Rock all around the Sentinels: no path out to any forest edge.
      const tiles = sentinels.map((e) => tileOf(e));
      const xs = tiles.map((t) => t.tileX),
        ys = tiles.map((t) => t.tileY);
      const [x0, x1] = [Math.min(...xs) - 1, Math.max(...xs) + 1];
      const [y0, y1] = [Math.min(...ys) - 1, Math.max(...ys) + 1];
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++)
          if (x === x0 || x === x1 || y === y0 || y === y1)
            state.map.terrain[y * state.map.width + x] = TERRAIN_ROCK;
      for (let decision = 0; decision < 5; decision++) {
        expect(gather(state, owner)).toEqual([]);
        for (let i = 0; i < 10; i++) step(state);
      }
    },
  );

  it.each(OWNERS)(
    "sends nobody on a map with no forest near home (owner %i)",
    (owner) => {
      const state = createGame(2026, "copper-spring", "skirmish", "hard");
      state.explored[owner]!.fill(1);
      const hq = headquarters(state, owner)!;
      for (let i = 0; i < MIN_FIGHTERS_FOR_CAMOUFLAGE; i++)
        spawnEntity(state, "soldier", owner, {
          x: hq.x,
          y: hq.y + 2500 + i * 400,
        }).order = { type: "idle" };
      expect(camouflageSpot(observe(state, owner), owner, hq)).toBeUndefined();
      expect(gather(state, owner)).toEqual([]);
    },
  );
});
