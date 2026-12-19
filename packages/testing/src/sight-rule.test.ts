/**
 * The match-start choice between the permanent shroud (Classic, the default)
 * and live sight (#358): one rule for both players, kept in the game state
 * so snapshots and replays continue under it.
 */
import { describe, expect, it } from "vitest";
import { tileCenter } from "@bac/content";
import type { GameState } from "@bac/shared";
import {
  canObserve,
  createGame,
  hashState,
  headquarters,
  observe,
  restore,
  serialize,
  spawnEntity,
  step,
} from "@bac/simulation";
import { SkirmishOpponent } from "@bac/computer-ai";
import { createLiveGame } from "./explore";

/**
 * Blue's Sentinel sees an unarmed red Harvester, then walks away from it:
 * the Harvester's ground stays explored, but leaves Blue's sight.
 */
function scoutAndLeave(state: GameState) {
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  const scout = spawnEntity(state, "soldier", 0, tileCenter(20, 14));
  const enemy = spawnEntity(state, "harvester", 1, tileCenter(24, 14));
  enemy.order = { type: "idle" };
  step(state);
  const seen = canObserve(state, 0, enemy);
  Object.assign(scout, tileCenter(12, 14));
  step(state);
  return { seen, enemy };
}

describe("the fog-of-war rule chosen for a match", () => {
  it("is the permanent shroud unless live sight is chosen", () => {
    expect(createGame().liveSight).toBeUndefined();
    expect(createGame(5, undefined, "survival").liveSight).toBeUndefined();
    expect(createLiveGame().liveSight).toBe(true);
    expect(createLiveGame(5, undefined, "survival").liveSight).toBe(true);
  });

  it("keeps an enemy on explored ground in view under the permanent shroud, and hides it once out of sight with live sight", () => {
    const classic = createGame();
    const left = scoutAndLeave(classic);
    expect(left.seen).toBe(true);
    expect(canObserve(classic, 0, left.enemy)).toBe(true);
    expect(
      observe(classic, 0).entities.some((e) => e.id === left.enemy.id),
    ).toBe(true);

    const live = createLiveGame();
    const gone = scoutAndLeave(live);
    expect(gone.seen).toBe(true);
    expect(canObserve(live, 0, gone.enemy)).toBe(false);
    expect(observe(live, 0).entities.some((e) => e.id === gone.enemy.id)).toBe(
      false,
    );
  });

  it("shows crystal fields only on explored ground under the permanent shroud, and all of them with live sight", () => {
    const classic = observe(createGame(), 0).map.deposits;
    const live = observe(createLiveGame(), 0).map.deposits;
    expect(live).toHaveLength(createGame().map.deposits.length);
    expect(classic.length).toBeGreaterThan(0);
    expect(classic.length).toBeLessThan(live.length);
  });

  it("with live sight, hides a salvage pile until it is seen, then shows the amount last seen", () => {
    // A pile appears where a Harvester was destroyed (#136). Unlike a crystal
    // field it is not part of the map, so showing it unseen would give away
    // where a Harvester fell.
    const state = createLiveGame();
    state.entities = state.entities.filter((e) => e.kind === "headquarters");
    const scout = spawnEntity(state, "soldier", 0, tileCenter(12, 14));
    const pile = {
      id: state.nextId++,
      ...tileCenter(24, 14),
      amount: 40,
      salvage: true as const,
    };
    state.map.deposits.push(pile);
    const shown = () =>
      observe(state, 0).map.deposits.find((d) => d.id === pile.id);
    step(state);
    expect(shown()).toBeUndefined();
    // In sight: shown as it is.
    Object.assign(scout, tileCenter(20, 14));
    step(state);
    expect(shown()?.amount).toBe(40);
    // Out of sight again, after red took some: the amount Blue last saw.
    Object.assign(scout, tileCenter(12, 14));
    pile.amount = 10;
    step(state);
    expect(shown()?.amount).toBe(40);
  });

  it("remembers nothing under the permanent shroud, where a building seen stays in view", () => {
    for (const [state, live] of [
      [createGame(), false],
      [createLiveGame(), true],
    ] as const) {
      const base = headquarters(state, 1)!;
      const scout = spawnEntity(state, "soldier", 0, {
        x: base.x - 3000,
        y: base.y,
      });
      step(state);
      expect(canObserve(state, 0, base)).toBe(true);
      Object.assign(scout, tileCenter(20, 14));
      step(state);
      expect(canObserve(state, 0, base)).toBe(!live);
      expect(state.rememberedBuildings[0].map((b) => b.id)).toEqual(
        live ? [base.id] : [],
      );
    }
  });

  it("applies to both players alike: the opponent's observation follows the same rule", () => {
    for (const [state, hidden] of [
      [createGame(), false],
      [createLiveGame(), true],
    ] as const) {
      state.entities = state.entities.filter((e) => e.kind === "headquarters");
      const scout = spawnEntity(state, "soldier", 1, tileCenter(20, 14));
      const blue = spawnEntity(state, "harvester", 0, tileCenter(16, 14));
      blue.order = { type: "idle" };
      step(state);
      expect(canObserve(state, 1, blue)).toBe(true);
      Object.assign(scout, tileCenter(28, 14));
      step(state);
      expect(observe(state, 1).entities.some((e) => e.id === blue.id)).toBe(
        !hidden,
      );
    }
  });

  it("is kept through a snapshot, which continues identically under it", () => {
    for (const make of [createGame, createLiveGame]) {
      const state = make(77);
      const ai = new SkirmishOpponent();
      for (let i = 0; i < 120; i++) {
        for (const c of ai.commands(state, 1)) state.commands.push(c);
        step(state);
      }
      const copy = restore(serialize(state));
      expect(copy.liveSight).toBe(state.liveSight);
      for (let i = 0; i < 200; i++) {
        step(state);
        step(copy);
      }
      expect(hashState(copy)).toBe(hashState(state));
    }
  });

  it.each([0, 1] as const)(
    "with live sight, a camouflaged enemy in current sight stays hidden until revealed (#321), for watcher %i",
    (watcher) => {
      const state = createLiveGame();
      state.entities = state.entities.filter((e) => e.kind === "headquarters");
      const enemyOwner = watcher === 0 ? 1 : 0;
      const scout = spawnEntity(state, "soldier", watcher, tileCenter(20, 14));
      const hidden = spawnEntity(
        state,
        "soldier",
        enemyOwner,
        tileCenter(22, 14),
      );
      for (const unit of [scout, hidden]) {
        unit.order = { type: "idle" };
        unit.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
      }
      hidden.camouflagedUntil = state.tick + 50;
      step(state);
      // Two tiles away: in sight, beyond the one-tile reveal.
      expect(state.visible[watcher][14 * state.map.width + 22]).toBe(1);
      expect(canObserve(state, watcher, hidden)).toBe(false);
      expect(observe(state, watcher).entities).not.toContainEqual(hidden);
      hidden.camouflagedUntil = 0;
      expect(canObserve(state, watcher, hidden)).toBe(true);
    },
  );

  it("loads a snapshot from before live sight and drones, checking drones before sight reads them", () => {
    // Sight includes drones, and an older snapshot has neither sight nor a
    // drone list: sight is rebuilt only after the drones are restored.
    const state = createGame();
    for (let i = 0; i < 5; i++) step(state);
    const legacy = () => {
      const snapshot = JSON.parse(serialize(state));
      delete snapshot.visible;
      delete snapshot.rememberedBuildings;
      delete snapshot.rememberedDeposits;
      delete snapshot.drones;
      for (const player of snapshot.players) {
        delete player.drones;
        delete player.nextDroneTick;
      }
      return snapshot;
    };
    const restored = restore(JSON.stringify(legacy()));
    expect(restored.drones).toEqual([]);
    const hq = headquarters(restored, 0)!;
    const tile =
      Math.floor(hq.y / 1000) * restored.map.width + Math.floor(hq.x / 1000);
    expect(restored.visible[0][tile]).toBe(1);
    // A malformed drone list is refused by its own check, not read first.
    const broken = legacy();
    broken.drones = [{ id: "not a drone" }];
    expect(() => restore(JSON.stringify(broken))).toThrow(
      "Invalid drone flight",
    );
  });

  it("loads a snapshot made before the choice existed under the permanent shroud, and refuses any other value", () => {
    const old = JSON.parse(serialize(createGame())) as GameState;
    expect(Object.hasOwn(old, "liveSight")).toBe(false);
    expect(restore(JSON.stringify(old)).liveSight).toBeUndefined();
    for (const value of [false, 1, "live", null]) {
      const bad = { ...old, liveSight: value };
      expect(() => restore(JSON.stringify(bad))).toThrow(
        "Invalid sight rule in snapshot",
      );
    }
  });
});
