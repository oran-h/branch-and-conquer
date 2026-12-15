import { describe, expect, it } from "vitest";
import type { PlayerId } from "@bac/shared";
import { TRENCH_COST, tileCenter } from "@bac/content";
import {
  createGame,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
  tileOf,
  walkable,
} from "@bac/simulation";

function fixture(owner: PlayerId) {
  const state = createGame(42);
  state.entities = state.entities.filter(
    (unit) => unit.kind === "headquarters",
  );
  for (const unit of state.entities) unit.queue = [];
  state.commands = [];
  state.players[owner].credits = 1000;
  // Isolate footprint boundaries from surrounding authored rocks and cliffs.
  state.map.terrain.fill(0);
  state.map.elevation!.fill(0);
  const building = state.garrisons![0]!;
  const at = tileOf(building);
  const sentinel = spawnEntity(
    state,
    "soldier",
    owner,
    tileCenter(at.tileX + 2, at.tileY),
  );
  step(state);
  const dig = (tileX: number, tileY: number) =>
    submitCommand(state, {
      type: "dig-trench",
      playerId: owner,
      tick: state.tick,
      sentinelId: sentinel.id,
      tileX,
      tileY,
    });
  return { state, building, sentinel, at, dig };
}

describe("trench digging inside strongpoints (#818)", () => {
  it.each([0, 1] as const)(
    "refuses the occupied centre tile without charging player %i or using a trench slot",
    (owner) => {
      const state = createGame(42);
      state.entities = state.entities.filter(
        (entity) => entity.kind === "headquarters",
      );
      for (const entity of state.entities) entity.queue = [];
      state.commands = [];
      state.players[owner].credits = 1000;
      const building = state.garrisons![0]!;
      const { tileX, tileY } = tileOf(building);
      // The doorway is two tiles from the centre: within digging range,
      // on actual open ground outside the intact 3-by-3 shell.
      const sentinel = spawnEntity(
        state,
        "soldier",
        owner,
        tileCenter(tileX + 2, tileY),
      );
      step(state);
      expect(walkable(state, tileX + 2, tileY, sentinel)).toBe(true);
      expect(walkable(state, tileX, tileY, sentinel)).toBe(false);
      const credits = state.players[owner].credits;
      const trenches = structuredClone(state.trenches);
      const health = building.health;
      const result = submitCommand(state, {
        type: "dig-trench",
        playerId: owner,
        tick: state.tick,
        sentinelId: sentinel.id,
        tileX,
        tileY,
      });
      step(state);
      expect(result.ok).toBe(false);
      expect(state.players[owner].credits).toBe(credits);
      expect(state.trenches).toEqual(trenches);
      expect(building.health).toBe(health);
    },
  );

  it.each([0, 1] as const)(
    "refuses new shell-edge and corner trenches but preserves saved ones for player %i",
    (owner) => {
      const { state, sentinel, at, dig } = fixture(owner);
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const x = at.tileX + dx,
            y = at.tileY + dy;
          // Approach this edge from outside the shell, within digging range.
          const side = dx <= 0 ? -2 : 2;
          Object.assign(sentinel, tileCenter(x + side, y));
          expect(walkable(state, x + side, y, sentinel)).toBe(true);
          expect(dig(x, y)).toEqual({
            ok: false,
            reason: "A building is in the way.",
          });
          step(state);
          expect(state.players[owner].credits).toBe(1000);
          expect(state.trenches).toEqual([]);
        }
      // Older rules allowed these trenches: loading preserves the paid state
      // even though the same placement is now refused for a new command.
      const snapshot = JSON.parse(serialize(state));
      snapshot.trenches.push({
        owner,
        tileX: at.tileX + 1,
        tileY: at.tileY + 1,
      });
      expect(restore(JSON.stringify(snapshot)).trenches).toEqual(
        snapshot.trenches,
      );
    },
  );

  it.each([0, 1] as const)(
    "allows adjacent open ground and preserves the trench and payment after restore for player %i",
    (owner) => {
      const { state, building, sentinel, at, dig } = fixture(owner);
      const tileX = at.tileX + 2,
        tileY = at.tileY - 1;
      expect(dig(tileX, tileY)).toEqual({ ok: true });
      step(state);
      expect(state.players[owner].credits).toBe(1000 - TRENCH_COST);
      expect(state.trenches).toEqual([{ owner, tileX, tileY }]);
      expect(walkable(state, tileX, tileY, sentinel)).toBe(true);
      expect(building.health).toBeGreaterThan(0);
      const resumed = restore(serialize(state));
      expect(resumed.trenches).toEqual(state.trenches);
      step(resumed);
      expect(resumed.players[owner].credits).toBe(1000 - TRENCH_COST);
    },
  );

  it.each([0, 1] as const)(
    "allows digging on the freed centre after a strongpoint collapses for player %i",
    (owner) => {
      const { state, building, sentinel, at, dig } = fixture(owner);
      // Empty shells have no occupants to release; zero health is their
      // ordinary collapsed state, which opens their footprint to movement.
      building.health = 0;
      expect(walkable(state, at.tileX, at.tileY, sentinel)).toBe(true);
      expect(dig(at.tileX, at.tileY)).toEqual({ ok: true });
      step(state);
      expect(state.players[owner].credits).toBe(1000 - TRENCH_COST);
      expect(state.trenches).toEqual([{ owner, ...at }]);
      expect(walkable(state, at.tileX, at.tileY, sentinel)).toBe(true);
      const resumed = restore(serialize(state));
      expect(resumed.trenches).toEqual(state.trenches);
      expect(resumed.garrisons![0]!.health).toBe(0);
    },
  );
});
