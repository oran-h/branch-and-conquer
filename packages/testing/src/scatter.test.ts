import { describe, expect, it } from "vitest";
import { SCATTER_DISTANCE, tileCenter, TRENCH_COST } from "@bac/content";
import {
  createGame,
  hashState,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import {
  TILE,
  type Entity,
  type GameState,
  type PlayerId,
  type UnitKind,
} from "@bac/shared";
import { advance } from "./index";

// Scatter (#756): one command spreads the selected infantry apart, each
// unit on its own move order away from the group's center, at most two
// tiles from where it stands.

/** Flat, fully explored Copper Spring with only the headquarters. */
function field(): GameState {
  const state = createGame(2026, "copper-spring");
  state.map.terrain.fill(0);
  state.map.elevation!.fill(0);
  state.map.vantagePoints = [];
  state.map.deposits = [];
  state.explored.forEach((tiles) => tiles.fill(1));
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return state;
}

function unit(
  state: GameState,
  kind: UnitKind,
  owner: PlayerId,
  x: number,
  y: number,
): Entity {
  const entity = spawnEntity(state, kind, owner, tileCenter(x, y));
  entity.order = { type: "idle" };
  return entity;
}

const scatter = (state: GameState, owner: PlayerId, units: Entity[]) =>
  submitCommand(state, {
    type: "scatter",
    playerId: owner,
    tick: state.tick,
    entityIds: units.map((u) => u.id),
  });

const tileOf = (e: Entity) => ({
  tileX: Math.floor(e.x / TILE),
  tileY: Math.floor(e.y / TILE),
});

describe("scatter (#756)", () => {
  it.each([0, 1] as const)(
    "spreads a stacked squad onto distinct nearby tiles (owner %i)",
    (owner) => {
      const state = field();
      const squad = [
        unit(state, "soldier", owner, 20, 15),
        unit(state, "soldier", owner, 20, 15),
        unit(state, "medic", owner, 20, 15),
        unit(state, "soldier", owner, 21, 15),
      ];
      const before = squad.map((u) => ({ x: u.x, y: u.y }));
      expect(scatter(state, owner, squad)).toEqual({ ok: true });
      advance(state, 120);
      const tiles = squad.map((u) => `${tileOf(u).tileX},${tileOf(u).tileY}`);
      expect(new Set(tiles).size).toBe(squad.length);
      for (const [i, u] of squad.entries()) {
        expect(u.order.type).toBe("idle"); // arrived
        const moved = Math.hypot(u.x - before[i]!.x, u.y - before[i]!.y);
        expect(moved).toBeGreaterThan(0);
        expect(moved).toBeLessThanOrEqual(SCATTER_DISTANCE + TILE);
      }
    },
  );

  it("bounds each destination by the unit's own position, not the center", () => {
    const state = field();
    // Two units far apart: the center is 4 tiles from each, yet neither may
    // be sent farther than SCATTER_DISTANCE from where it stands.
    const squad = [
      unit(state, "soldier", 0, 16, 15),
      unit(state, "soldier", 0, 24, 15),
    ];
    const before = squad.map((u) => ({ x: u.x, y: u.y }));
    expect(scatter(state, 0, squad)).toEqual({ ok: true });
    step(state);
    for (const [i, u] of squad.entries()) {
      expect(u.order.type).toBe("move");
      const destination = (u.order as { destination: { x: number; y: number } })
        .destination;
      expect(
        Math.hypot(destination.x - before[i]!.x, destination.y - before[i]!.y),
      ).toBeLessThanOrEqual(SCATTER_DISTANCE);
      // Away from the center: the left unit goes left, the right one right.
      expect(Math.sign(destination.x - before[i]!.x)).toBe(i === 0 ? -1 : 1);
    }
  });

  it("ignores vehicles and the enemy in a mixed selection", () => {
    const state = field();
    const soldier = unit(state, "soldier", 0, 20, 15);
    const tank = unit(state, "tank", 0, 20, 16);
    tank.lastAttackerId = 7;
    // Far enough that nobody opens fire during the step.
    const enemy = unit(state, "soldier", 1, 40, 15);
    const result = submitCommand(state, {
      type: "scatter",
      playerId: 0,
      tick: state.tick,
      entityIds: [soldier.id, tank.id, enemy.id],
    });
    // The enemy unit in the ids makes the shared ownership rule refuse.
    expect(result).toEqual({
      ok: false,
      reason: "Orders require your own units.",
    });
    expect(scatter(state, 0, [soldier, tank])).toEqual({ ok: true });
    step(state);
    expect(soldier.order.type).toBe("move");
    expect(tank.order.type).toBe("idle");
    expect(tank.lastAttackerId).toBe(7); // untouched: no new order for it
    expect(enemy.order.type).toBe("idle");
  });

  it("refuses a selection with nothing to scatter", () => {
    const state = field();
    const tank = unit(state, "tank", 0, 20, 15);
    expect(scatter(state, 0, [tank])).toEqual({
      ok: false,
      reason: "Select infantry that can scatter.",
    });
  });

  it("does not pull entrenched Sentinels out of their trench", () => {
    const state = field();
    state.players[0].credits = 2 * TRENCH_COST;
    const digger = unit(state, "soldier", 0, 20, 15);
    expect(
      submitCommand(state, {
        type: "dig-trench",
        playerId: 0,
        tick: state.tick,
        sentinelId: digger.id,
        tileX: 20,
        tileY: 15,
      }).ok,
    ).toBe(true);
    advance(state, 300); // trench finished, digger stands in it
    expect(state.trenches).toHaveLength(1);
    const entrenchedOnly = scatter(state, 0, [digger]);
    expect(entrenchedOnly).toEqual({
      ok: false,
      reason: "Select infantry that can scatter.",
    });
    // In a mixed squad the entrenched one stays while the other moves.
    const walker = unit(state, "soldier", 0, 21, 15);
    const posted = { x: digger.x, y: digger.y };
    expect(scatter(state, 0, [digger, walker])).toEqual({ ok: true });
    advance(state, 80);
    expect(digger).toMatchObject(posted);
    expect(walker.order.type).toBe("idle");
    expect(tileOf(walker)).not.toEqual({ tileX: 21, tileY: 15 });
  });

  it("leaves a unit in place when every nearby tile is taken", () => {
    const state = field();
    const cornered = unit(state, "soldier", 0, 2, 2);
    // Wall in the corner: everything within reach is rock.
    const { width } = state.map;
    for (let y = 0; y <= 4; y++)
      for (let x = 0; x <= 4; x++)
        if (!(x === 2 && y === 2)) state.map.terrain[y * width + x] = 1;
    const posted = { x: cornered.x, y: cornered.y };
    expect(scatter(state, 0, [cornered])).toEqual({ ok: true });
    advance(state, 40);
    expect(cornered).toMatchObject(posted);
    expect(cornered.order.type).toBe("idle");
  });

  it("replaces attack orders, and a later Stop overrides the scatter move", () => {
    const state = field();
    const soldier = unit(state, "soldier", 0, 20, 15);
    const enemy = unit(state, "soldier", 1, 26, 15);
    expect(
      submitCommand(state, {
        type: "attack",
        playerId: 0,
        tick: state.tick,
        entityIds: [soldier.id],
        targetId: enemy.id,
      }).ok,
    ).toBe(true);
    step(state);
    expect(soldier.order.type).toBe("attack");
    expect(scatter(state, 0, [soldier])).toEqual({ ok: true });
    step(state);
    expect(soldier.order.type).toBe("move");
    expect(
      submitCommand(state, {
        type: "stop",
        playerId: 0,
        tick: state.tick,
        entityIds: [soldier.id],
      }).ok,
    ).toBe(true);
    step(state);
    expect(soldier.order.type).toBe("idle");
    const stopped = { x: soldier.x, y: soldier.y };
    advance(state, 40);
    expect(soldier).toMatchObject(stopped);
  });

  it("is deterministic across a snapshot taken before the command applies", () => {
    const state = field();
    const squad = [
      unit(state, "soldier", 0, 20, 15),
      unit(state, "soldier", 0, 20, 15),
      unit(state, "medic", 0, 20, 15),
    ];
    expect(scatter(state, 0, squad)).toEqual({ ok: true });
    const copy = restore(serialize(state));
    for (let i = 0; i < 60; i++) {
      step(state);
      step(copy);
      expect(hashState(copy)).toBe(hashState(state));
    }
  });

  it("gives stacked units id-based directions, so they never share a tile", () => {
    const state = field();
    const squad = Array.from({ length: 8 }, () =>
      unit(state, "soldier", 0, 20, 15),
    );
    expect(scatter(state, 0, squad)).toEqual({ ok: true });
    step(state);
    const destinations = squad
      .filter((u) => u.order.type === "move")
      .map(
        (u) =>
          (u.order as { destination: { x: number; y: number } }).destination,
      )
      .map((d) => `${Math.floor(d.x / TILE)},${Math.floor(d.y / TILE)}`);
    expect(destinations.length).toBe(8);
    expect(new Set(destinations).size).toBe(8);
  });
});
