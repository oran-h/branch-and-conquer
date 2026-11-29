/**
 * Territory (#365) with live sight (#358): enemies on explored ground out of
 * current sight are hidden, so the border there is the one the player last
 * saw. In Classic the border follows explored ground, as on main.
 */
import { describe, expect, it } from "vitest";
import { TERRITORY, tileCenter } from "@bac/content";
import type { Entity, GameState, PlayerId } from "@bac/shared";
import {
  createGame,
  headquarters,
  isOwnable,
  observe,
  restore,
  revealVision,
  serialize,
  spawnEntity,
  step,
  updateTerritory,
  validateCommand,
} from "@bac/simulation";
import { createLiveGame } from "./explore";

const FLAT = { ...TERRITORY, distanceStrength: 0 };
const UPDATES = FLAT.neutralThreshold / FLAT.baseRate;
const other = (owner: PlayerId): PlayerId => (owner === 0 ? 1 : 0);

/** The neutral, ownable tile halfway between the headquarters. */
function midline(state: GameState) {
  const [blue, red] = [headquarters(state, 0)!, headquarters(state, 1)!];
  let best = { x: 0, y: 0 },
    gap = Infinity;
  for (let y = 0; y < state.map.height; y++)
    for (let x = 0; x < state.map.width; x++) {
      if (!isOwnable(state, x, y)) continue;
      const c = tileCenter(x, y);
      const g = Math.abs(
        Math.hypot(c.x - blue.x, c.y - blue.y) -
          Math.hypot(c.x - red.x, c.y - red.y),
      );
      if (g < gap) [best, gap] = [{ x, y }, g];
    }
  return best;
}

function idle(
  state: GameState,
  owner: PlayerId,
  at: { x: number; y: number },
): Entity {
  const unit = spawnEntity(state, "soldier", owner, at);
  unit.order = { type: "idle" };
  unit.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
  return unit;
}

/** Moves `unit` back onto its own headquarters' position, out of sight of the middle. */
function goHome(state: GameState, unit: Entity): void {
  const home = headquarters(state, unit.owner)!;
  Object.assign(unit, { x: home.x, y: home.y });
}

/**
 * `watcher`'s scout sees the midline tile, then leaves; an enemy Sentinel
 * then stands on it, out of the watcher's sight.
 */
function scene(live: boolean, watcher: PlayerId) {
  const state = live ? createLiveGame() : createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const tile = midline(state);
  const index = tile.y * state.map.width + tile.x;
  const scout = idle(state, watcher, tileCenter(tile.x, tile.y));
  revealVision(state);
  expect(state.explored[watcher][index]).toBe(1);
  goHome(state, scout);
  revealVision(state);
  const enemy = idle(state, other(watcher), tileCenter(tile.x, tile.y));
  revealVision(state);
  const seen = () => observe(state, watcher).territory!;
  return { state, tile, index, scout, enemy, seen };
}

describe("territory with live sight (#358, #365)", () => {
  it.each([0, 1] as const)(
    "out of sight, an enemy's capture shows neither progress nor the new owner, for watcher %i",
    (watcher) => {
      const { state, index, seen } = scene(true, watcher);
      expect(state.visible[watcher][index]).toBe(0);
      updateTerritory(state, FLAT);
      expect(state.territory!.progress[index]).not.toBe(0);
      expect(seen().progress[index]).toBe(0);
      for (let i = 1; i < UPDATES; i++) updateTerritory(state, FLAT);
      expect(state.territory!.owner[index]).toBe(other(watcher));
      // Still neutral, as the watcher last saw it.
      expect(seen().owner[index]).toBe(-1);
      // The capturing side sees its own new ground.
      expect(observe(state, other(watcher)).territory!.owner[index]).toBe(
        other(watcher),
      );
    },
  );

  it.each([0, 1] as const)(
    "back in sight, the real border and capture show, and are remembered when it leaves again, for watcher %i",
    (watcher) => {
      const { state, tile, index, scout, seen } = scene(true, watcher);
      for (let i = 0; i < UPDATES; i++) updateTerritory(state, FLAT);
      Object.assign(scout, tileCenter(tile.x, tile.y));
      step(state);
      expect(state.visible[watcher][index]).toBe(1);
      expect(seen().owner[index]).toBe(other(watcher));
      goHome(state, scout);
      revealVision(state);
      expect(state.visible[watcher][index]).toBe(0);
      expect(seen().owner[index]).toBe(other(watcher));
    },
  );

  it.each([0, 1] as const)(
    "in Classic the border on explored ground stays live, as on main, for watcher %i",
    (watcher) => {
      const { state, index, seen } = scene(false, watcher);
      expect(state.rememberedTerritory).toBeUndefined();
      updateTerritory(state, FLAT);
      expect(seen().progress[index]).toBe(state.territory!.progress[index]);
      for (let i = 1; i < UPDATES; i++) updateTerritory(state, FLAT);
      expect(seen().owner[index]).toBe(other(watcher));
    },
  );

  it("never gives a player the other side's memory", () => {
    const state = createLiveGame();
    expect(observe(state, 0).rememberedTerritory![1]).toEqual([]);
    expect(observe(state, 1).rememberedTerritory![0]).toEqual([]);
  });

  it("starts from the public starting territory", () => {
    const state = createLiveGame();
    expect(state.rememberedTerritory![0]).toEqual(state.territory!.owner);
    expect(state.rememberedTerritory![1]).toEqual(state.territory!.owner);
  });
});

describe("the remembered border in a snapshot (#358, #365)", () => {
  it("continues identically, and refuses a malformed memory or one in Classic", () => {
    const { state } = scene(true, 0);
    for (let i = 0; i < UPDATES; i++) updateTerritory(state, FLAT);
    const copy = restore(serialize(state));
    expect(copy.rememberedTerritory).toEqual(state.rememberedTerritory);
    for (const corrupt of [
      (s: GameState) => (s.rememberedTerritory![0][0] = 2),
      (s: GameState) => s.rememberedTerritory!.pop(),
      (s: GameState) => s.rememberedTerritory![1].pop(),
    ]) {
      const bad = JSON.parse(serialize(state)) as GameState;
      corrupt(bad);
      expect(() => restore(JSON.stringify(bad))).toThrow(
        "Invalid territory memory",
      );
    }
    const classic = JSON.parse(serialize(createGame())) as GameState;
    classic.rememberedTerritory = [[], []];
    expect(() => restore(JSON.stringify(classic))).toThrow(
      "Invalid territory memory",
    );
  });

  it("gives a live sight snapshot from before the memory the starting border, not the current one", () => {
    const { state, index } = scene(true, 0);
    for (let i = 0; i < UPDATES; i++) updateTerritory(state, FLAT);
    const legacy = JSON.parse(serialize(state)) as GameState;
    delete legacy.rememberedTerritory;
    const loaded = restore(JSON.stringify(legacy));
    // Red took the tile out of Blue's sight; loading does not tell Blue.
    expect(loaded.territory!.owner[index]).toBe(1);
    expect(observe(loaded, 0).territory!.owner[index]).toBe(-1);
  });
});

describe("harvest orders and what the player knows (#358, #365, #401)", () => {
  /**
   * `watcher`'s Harvester at home, and the crystal field nearest the midline:
   * explored by the watcher but out of its sight, and now enemy ground.
   */
  function harvestScene(live: boolean, watcher: PlayerId) {
    const state = live ? createLiveGame() : createGame();
    state.entities = state.entities.filter((e) => e.kind === "headquarters");
    const home = headquarters(state, watcher)!;
    const harvester = spawnEntity(state, "harvester", watcher, {
      x: home.x + (watcher === 0 ? 2500 : -2500),
      y: home.y,
    });
    harvester.order = { type: "idle" };
    const mid = tileCenter(midline(state).x, midline(state).y);
    const field = state.map.deposits
      .filter((d) => !d.salvage && d.amount > 0)
      .sort(
        (a, b) =>
          Math.hypot(a.x - mid.x, a.y - mid.y) -
          Math.hypot(b.x - mid.x, b.y - mid.y),
      )[0]!;
    const tile =
      Math.floor(field.y / 1000) * state.map.width + Math.floor(field.x / 1000);
    revealVision(state);
    state.explored[watcher][tile] = 1;
    expect(state.visible[watcher][tile]).toBe(0);
    const order = (depositId: number) =>
      validateCommand(state, {
        type: "harvest",
        playerId: watcher,
        tick: state.tick,
        entityIds: [harvester.id],
        depositId,
      });
    return { state, field, tile, order };
  }
  const ENEMY_GROUND = "That deposit is in enemy territory.";

  it.each([0, 1] as const)(
    "with live sight, an out-of-sight capture does not make the order refused, for watcher %i",
    (watcher) => {
      const { state, field, tile, order } = harvestScene(true, watcher);
      state.territory!.owner[tile] = other(watcher);
      expect(state.rememberedTerritory![watcher][tile]).not.toBe(
        other(watcher),
      );
      expect(order(field.id)).toEqual({ ok: true });
      // In sight, the real owner decides.
      const scout = idle(state, watcher, { x: field.x + 1000, y: field.y });
      revealVision(state);
      expect(state.visible[watcher][tile]).toBe(1);
      expect(order(field.id)).toEqual({ ok: false, reason: ENEMY_GROUND });
      goHome(state, scout);
      revealVision(state);
      // Out of sight again, the owner it saw is remembered.
      expect(order(field.id)).toEqual({ ok: false, reason: ENEMY_GROUND });
    },
  );

  it.each([0, 1] as const)(
    "in Classic, enemy ground on explored tiles is refused, as on main, for watcher %i",
    (watcher) => {
      const { state, field, tile, order } = harvestScene(false, watcher);
      state.territory!.owner[tile] = other(watcher);
      expect(order(field.id)).toEqual({ ok: false, reason: ENEMY_GROUND });
    },
  );

  it.each([0, 1] as const)(
    "with live sight, an order on a salvage pile is refused until the pile is seen, for watcher %i",
    (watcher) => {
      const { state, field, order } = harvestScene(true, watcher);
      const pile = {
        id: state.nextId++,
        x: field.x,
        y: field.y + 1000,
        amount: 40,
        salvage: true as const,
      };
      state.map.deposits.push(pile);
      const pileTile =
        Math.floor(pile.y / 1000) * state.map.width + Math.floor(pile.x / 1000);
      state.explored[watcher][pileTile] = 1;
      expect(order(pile.id)).toMatchObject({ ok: false });
      idle(state, watcher, { x: pile.x + 1000, y: pile.y });
      revealVision(state);
      expect(order(pile.id)).toEqual({ ok: true });
    },
  );

  it.each([0, 1] as const)(
    "in Classic, a salvage pile on explored ground can be ordered, as on main, for watcher %i",
    (watcher) => {
      const { state, field, order } = harvestScene(false, watcher);
      const pile = {
        id: state.nextId++,
        x: field.x,
        y: field.y + 1000,
        amount: 40,
        salvage: true as const,
      };
      state.map.deposits.push(pile);
      state.explored[watcher][
        Math.floor(pile.y / 1000) * state.map.width + Math.floor(pile.x / 1000)
      ] = 1;
      expect(order(pile.id)).toEqual({ ok: true });
    },
  );
});
