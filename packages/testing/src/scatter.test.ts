import { describe, expect, it } from "vitest";
import {
  DEFINITIONS,
  SCATTER_DISTANCE,
  tileCenter,
  TRENCH_COST,
} from "@bac/content";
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

  it.each([0, 1] as const)(
    "keeps order, waypoints and memory when open tiles exist but none is reachable (owner %i)",
    (owner) => {
      const state = field();
      const unit_ = unit(state, "soldier", owner, 20, 15);
      // A one-tile rock ring: tiles two steps out stay standable, but no
      // legal route leaves the pocket, so none of them is a destination.
      const { width } = state.map;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++)
          if (dx || dy) state.map.terrain[(15 + dy) * width + 20 + dx] = 1;
      // Hold position: an order the movement systems never advance on
      // their own, so any change here could only come from the scatter.
      unit_.order = { type: "hold-position" };
      unit_.waypoints = [{ type: "move", destination: tileCenter(10, 10) }];
      unit_.lastAttackerId = 7;
      unit_.lastAttackedTick = 5;
      expect(scatter(state, owner, [unit_])).toEqual({ ok: true });
      step(state);
      expect(unit_.order).toEqual({ type: "hold-position" });
      expect(unit_.waypoints).toEqual([
        { type: "move", destination: tileCenter(10, 10) },
      ]);
      expect(unit_.lastAttackerId).toBe(7);
      expect(unit_.lastAttackedTick).toBe(5);
    },
  );

  it.each([0, 1] as const)(
    "keeps a destination clear of a body overhanging from the next tile (owner %i)",
    (owner) => {
      const state = field();
      // A and B in a row: the center pushes B due east, toward the
      // Artillery parked just inside tile (22,15). Its 430 body reaches
      // within 615 of the centers of (21,15) and (22,15), so both are out
      // even though neither tile is the one it stands on's floor key.
      const a = unit(state, "soldier", owner, 19, 15);
      const b = unit(state, "soldier", owner, 20, 15);
      const artillery = unit(state, "artillery", owner === 0 ? 1 : 0, 22, 15);
      artillery.x = 22050;
      artillery.y = 15500;
      expect(scatter(state, owner, [a, b])).toEqual({ ok: true });
      step(state);
      expect(b.order.type).toBe("move");
      const destination = (b.order as { destination: { x: number; y: number } })
        .destination;
      const clearance =
        DEFINITIONS.soldier.radius + DEFINITIONS.artillery.radius;
      expect(
        Math.hypot(destination.x - artillery.x, destination.y - artillery.y),
      ).toBeGreaterThanOrEqual(clearance);
    },
  );

  it.each([0, 1] as const)(
    "moves the squad part that fits and leaves the rest untouched (owner %i)",
    (owner) => {
      const state = field();
      // A pocket open only to the east: three stacked Sentinels, two free
      // reachable tiles. The third finds nothing and keeps its order.
      const { width } = state.map;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++)
          if ((dx || dy) && !(dx === 1 && dy === 0))
            state.map.terrain[(15 + dy) * width + 20 + dx] = 1;
      const squad = [
        unit(state, "soldier", owner, 20, 15),
        unit(state, "soldier", owner, 20, 15),
        unit(state, "soldier", owner, 20, 15),
      ];
      squad[2]!.lastAttackerId = 7;
      expect(scatter(state, owner, squad)).toEqual({ ok: true });
      step(state);
      const moved = squad.filter((u) => u.order.type === "move");
      expect(moved).toHaveLength(2);
      const destinations = moved.map(
        (u) =>
          (u.order as { destination: { x: number; y: number } }).destination,
      );
      expect(new Set(destinations.map((d) => `${d.x},${d.y}`)).size).toBe(2);
      // The one that stays is untouched, memory included.
      expect(squad[2]!.order.type).toBe("idle");
      expect(squad[2]!.lastAttackerId).toBe(7);
    },
  );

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

  it.each([0, 1] as const)(
    "rechecks earlier destinations against an offset later fallback (owner %i)",
    (owner) => {
      const state = field();
      const { width, height } = state.map;
      // Flat one-tile corridor: only (18,15), (19,15), (20,15) are open.
      state.map.terrain.fill(1);
      for (const tx of [18, 19, 20]) state.map.terrain[15 * width + tx] = 0;
      const a = unit(state, "soldier", owner, 18, 15);
      const b = unit(state, "soldier", owner, 18, 15);
      const c = unit(state, "soldier", owner, 20, 15);
      c.x = 20800;
      c.y = 15500;
      expect(a.x).toBe(18500);
      expect(b.x).toBe(18500);
      expect(c.x).toBe(20800);
      expect(width).toBeGreaterThan(20);
      expect(height).toBeGreaterThan(15);

      expect(scatter(state, owner, [a, b, c])).toEqual({ ok: true });
      step(state);

      const squad = [a, b, c];
      const radius = DEFINITIONS.soldier.radius;
      const moving = squad.filter((u) => u.order.type === "move");
      const stationary = squad.filter((u) => u.order.type !== "move");
      expect(moving.length).toBeGreaterThanOrEqual(1);
      for (const mover of moving) {
        const dest = (mover.order as { destination: { x: number; y: number } })
          .destination;
        for (const stayed of stationary) {
          expect(
            Math.hypot(dest.x - stayed.x, dest.y - stayed.y),
          ).toBeGreaterThanOrEqual(2 * radius);
        }
        for (const other of moving) {
          if (other === mover) continue;
          const otherDest = (
            other.order as { destination: { x: number; y: number } }
          ).destination;
          expect(
            Math.hypot(dest.x - otherDest.x, dest.y - otherDest.y),
          ).toBeGreaterThanOrEqual(2 * radius);
        }
      }
    },
  );
});
