import { describe, expect, it } from "vitest";
import {
  TILE,
  type Entity,
  type GameState,
  type PlayerId,
  type UnitKind,
} from "@bac/shared";
import {
  DEFINITIONS,
  isDroneTarget,
  isInfantry,
  tileCenter,
  validateDefinitions,
} from "@bac/content";
import {
  canTarget,
  createGame,
  hashState,
  headquarters,
  isSetUp,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { advance } from "./index";
import { exploreAll } from "./explore";

const gunner = DEFINITIONS["machine-gunner"];
const setup = gunner.setupTicks!;
const other = (owner: PlayerId): PlayerId => (owner === 0 ? 1 : 0);

/**
 * Tile `(x, y)` as seen by `owner`: blue's tile, or its point mirror for red,
 * so both players fight the same scenario on the symmetric battlefield.
 */
function tile(owner: PlayerId, x: number, y: number) {
  return owner === 0 ? tileCenter(x, y) : tileCenter(71 - x, 47 - y);
}

/** Only the headquarters on a scouted battlefield (fog is not measured). */
function field() {
  const state = exploreAll(createGame());
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return state;
}

/** Shots `entity` fires from now on, read from each tick's new events. */
function shotsOver(state: GameState, entity: Entity, ticks: number) {
  const seen = new Set<string>();
  const from = state.tick;
  let shots = 0;
  for (let i = 0; i < ticks; i++) {
    step(state);
    for (const e of state.events)
      if (
        e.type === "shot" &&
        e.entityId === entity.id &&
        e.tick >= from &&
        !seen.has(`${e.tick}`)
      ) {
        seen.add(`${e.tick}`);
        shots++;
      }
  }
  return shots;
}

/** An enemy Sentinel in the gunner's range that holds its own fire. */
function dummy(state: GameState, owner: PlayerId, at: Entity) {
  const side = owner === 0 ? 1 : -1;
  const target = spawnEntity(state, "soldier", other(owner), {
    x: at.x + side * 3000,
    y: at.y,
  });
  target.weapon!.nextAttack = 1_000_000;
  return target;
}

describe("Machine Gunner (#253)", () => {
  it("costs its price at the headquarters and joins after its build time", () => {
    const state = createGame();
    const order = {
      type: "produce",
      kind: "machine-gunner",
      headquartersId: headquarters(state, 0)!.id,
      playerId: 0,
      tick: state.tick,
    } as const;
    state.players[0].credits = gunner.cost - 1;
    expect(submitCommand(state, order).ok).toBe(false);
    state.players[0].credits = gunner.cost;
    expect(submitCommand(state, order).ok).toBe(true);
    step(state);
    expect(state.players[0].credits).toBe(0);
    advance(state, gunner.buildTicks);
    expect(
      state.entities.filter((e) => e.kind === "machine-gunner"),
    ).toHaveLength(1);
  });

  it("is ground infantry with a rifle that outranges a Sentinel but not a Tank", () => {
    expect(gunner.weapon?.class).toBe("rifle");
    expect(gunner.armor).toBe("light");
    expect(isInfantry("machine-gunner")).toBe(true);
    expect(isDroneTarget("machine-gunner")).toBe(true);
    expect(canTarget({ kind: "machine-gunner" }, { kind: "aircraft" })).toBe(
      false,
    );
    expect(gunner.weapon!.range).toBeGreaterThan(
      DEFINITIONS.soldier.weapon!.range,
    );
    expect(gunner.weapon!.range).toBeLessThan(DEFINITIONS.tank.weapon!.range);
    expect(setup).toBeGreaterThan(0);
  });

  it.each([0, 1] as const)(
    "holds fire until it has stood still for its setup time, then fires rapidly, for owner %i",
    (owner) => {
      const state = field();
      const mg = spawnEntity(
        state,
        "machine-gunner",
        owner,
        tile(owner, 14, 37),
      );
      const target = dummy(state, owner, mg);
      // Just produced: not set up, so no shot although the target is in range.
      expect(isSetUp(state, mg)).toBe(false);
      expect(shotsOver(state, mg, setup - 1)).toBe(0);
      expect(target.health).toBe(target.maxHealth);
      // Set up: one shot per reload from then on.
      expect(shotsOver(state, mg, 2)).toBe(1);
      expect(isSetUp(state, mg)).toBe(true);
      expect(shotsOver(state, mg, gunner.weapon!.cooldown * 4)).toBe(4);
    },
  );

  it.each([0, 1] as const)(
    "moving undoes the setup: after it stops it holds fire for the full setup time again, for owner %i",
    (owner) => {
      const state = field();
      const mg = spawnEntity(
        state,
        "machine-gunner",
        owner,
        tile(owner, 14, 37),
      );
      advance(state, setup);
      expect(isSetUp(state, mg)).toBe(true);
      // Move two tiles along the enemy's line, staying in its range.
      expect(
        submitCommand(state, {
          type: "move",
          entityIds: [mg.id],
          destination: tile(owner, 14, 35),
          playerId: owner,
          tick: state.tick,
        }).ok,
      ).toBe(true);
      // The order applies on the next tick; then walk until it arrives.
      step(state);
      expect(mg.order.type).toBe("move");
      for (let i = 0; i < 200 && mg.order.type !== "idle"; i++) step(state);
      expect(mg.order.type).toBe("idle");
      // Just arrived: the move reset the setup.
      expect(isSetUp(state, mg)).toBe(false);
      const target = dummy(state, owner, mg);
      const waited = state.tick - mg.movedAt!;
      expect(shotsOver(state, mg, setup - waited - 1)).toBe(0);
      expect(target.health).toBe(target.maxHealth);
      expect(shotsOver(state, mg, 2)).toBe(1);
    },
  );

  it.each([0, 1] as const)(
    "keeps an attack order while it sets up, and fires once set up, for owner %i",
    (owner) => {
      const state = field();
      const mg = spawnEntity(
        state,
        "machine-gunner",
        owner,
        tile(owner, 14, 37),
      );
      const target = dummy(state, owner, mg);
      expect(
        submitCommand(state, {
          type: "attack",
          entityIds: [mg.id],
          targetId: target.id,
          playerId: owner,
          tick: state.tick,
        }).ok,
      ).toBe(true);
      expect(shotsOver(state, mg, setup - 2)).toBe(0);
      expect(mg.order).toEqual({ type: "attack", targetId: target.id });
      advance(state, 10);
      expect(target.health).toBeLessThan(target.maxHealth);
    },
  );

  it("continues identically from a snapshot taken while setting up", () => {
    const setupState = () => {
      const state = field();
      const mg = spawnEntity(state, "machine-gunner", 0, tile(0, 14, 37));
      dummy(state, 0, mg);
      return state;
    };
    const continuous = setupState();
    for (let i = 0; i < 80; i++) step(continuous);
    const resumed = setupState();
    for (let i = 0; i < 12; i++) step(resumed);
    const restored = restore(serialize(resumed));
    for (let i = 12; i < 80; i++) step(restored);
    expect(hashState(restored)).toBe(hashState(continuous));
  });

  it("restores only a past setup tick, only on a kind that sets up", () => {
    const state = field();
    const mg = spawnEntity(state, "machine-gunner", 0, tile(0, 14, 37));
    const sentinel = spawnEntity(state, "soldier", 0, tile(0, 14, 39));
    advance(state, 5);
    const snapshot = JSON.parse(serialize(state));
    const find = (s: GameState, id: number) =>
      s.entities.find((e: Entity) => e.id === id)!;
    const corrupt = (edit: (s: GameState) => void) => {
      const copy = structuredClone(snapshot);
      edit(copy);
      return () => restore(JSON.stringify(copy));
    };
    expect(corrupt((s) => (find(s, mg.id).movedAt = s.tick + 1))).toThrow();
    expect(corrupt((s) => (find(s, mg.id).movedAt = -1))).toThrow();
    expect(corrupt((s) => (find(s, sentinel.id).movedAt = 0))).toThrow();
    // An older snapshot without the field: the gunner sets up again.
    const legacy = structuredClone(snapshot);
    delete find(legacy, mg.id).movedAt;
    const restored = restore(JSON.stringify(legacy));
    expect(find(restored, mg.id).movedAt).toBe(restored.tick);
    expect(isSetUp(restored, find(restored, mg.id))).toBe(false);
  });

  it("rejects a setup time that is not a positive whole number on a weapon", () => {
    const bad =
      (value: number, kind: UnitKind = "machine-gunner") =>
      () =>
        validateDefinitions({
          ...DEFINITIONS,
          [kind]: { ...DEFINITIONS[kind], setupTicks: value },
        });
    expect(bad(0)).toThrow(/setupTicks/);
    expect(bad(1.5)).toThrow(/setupTicks/);
    expect(bad(10, "harvester")).toThrow(/setupTicks/);
    expect(() => validateDefinitions(DEFINITIONS)).not.toThrow();
  });

  describe("equal-cost fights (450 credits a side)", () => {
    /**
     * Three gunners in a line facing `red`, which attack-moves at them.
     * `mode` decides what the gunners do: hold a set-up position, advance
     * themselves, or redeploy past the enemy with a move order.
     */
    function clash(
      owner: PlayerId,
      enemy: UnitKind[],
      mode: "hold" | "advance" | "redeploy",
      foeColumn = mode === "redeploy" ? 20 : 30,
    ) {
      const state = field();
      const mgs = [0, 1, 2].map((i) =>
        spawnEntity(state, "machine-gunner", owner, tile(owner, 12, 35 + i)),
      );
      const foes = enemy.map((kind, i) =>
        spawnEntity(state, kind, other(owner), tile(owner, foeColumn, 35 + i)),
      );
      if (mode === "hold") advance(state, setup + 10);
      const send = (
        who: Entity[],
        player: PlayerId,
        type: "attack-move" | "move",
        x: number,
      ) =>
        submitCommand(state, {
          type,
          entityIds: who.map((u) => u.id),
          destination: tile(owner, x, 37),
          playerId: player,
          tick: state.tick,
        });
      if (mode === "advance") send(mgs, owner, "attack-move", 30);
      if (mode === "redeploy") send(mgs, owner, "move", 34);
      send(foes, other(owner), "attack-move", 12);
      for (let t = 0; t < 2400; t++) {
        step(state);
        const alive = (list: Entity[]) =>
          list.some((u) => state.entities.includes(u));
        if (!alive(mgs) || !alive(foes)) break;
      }
      return {
        mgs: mgs.filter((u) => state.entities.includes(u)).length,
        foes: foes.filter((u) => state.entities.includes(u)).length,
      };
    }

    function fight(
      owner: PlayerId,
      enemy: UnitKind[],
      mode: "hold" | "advance" | "redeploy",
      foeColumn = mode === "redeploy" ? 20 : 30,
    ) {
      return clash(owner, enemy, mode, foeColumn).mgs;
    }

    it.each([0, 1] as const)(
      "set up, three gunners beat a five-Sentinel rush, for owner %i",
      (owner) => {
        expect(3 * gunner.cost).toBe(5 * DEFINITIONS.soldier.cost);
        // From several starting distances (#288, #343): eliminating entity-order
        // first-shot bias makes col 32 end in a simultaneous mutual wipeout (0-0)
        // identically for both owners, while col 30 loses locally to terrain.
        const core = [26, 28, 30, 32, 34].map((column) =>
          clash(owner, Array(5).fill("soldier"), "hold", column),
        );
        expect(core.filter((r) => r.mgs > 0).length).toBeGreaterThanOrEqual(3);
        expect(core.filter((r) => r.foes === 0).length).toBeGreaterThanOrEqual(
          4,
        );
        const wins = [24, 26, 28, 30, 32, 34, 38].filter(
          (column) =>
            clash(owner, Array(5).fill("soldier"), "hold", column).mgs > 0,
        ).length;
        expect(wins).toBeGreaterThanOrEqual(5);
      },
    );

    it.each([0, 1] as const)(
      "they lose to a Tank push, when advancing and when caught redeploying, for owner %i",
      (owner) => {
        expect(fight(owner, ["tank", "soldier"], "hold")).toBe(0);
        expect(fight(owner, Array(5).fill("soldier"), "advance")).toBe(0);
        expect(fight(owner, Array(5).fill("soldier"), "redeploy")).toBe(0);
      },
    );
  });
  describe("setup on every firing path and after a cable car ride", () => {
    /** Tile `(x, y)` from `owner`'s side, as whole tile coordinates. */
    const tileXY = (owner: PlayerId, x: number, y: number) =>
      owner === 0 ? { x, y } : { x: 71 - x, y: 47 - y };

    /**
     * The enemy of `owner` launches a strike drone at `owner`'s tile
     * (14, 37), where a `kind` waits. `ready` places it long before the
     * launch; otherwise it joins just as the drone comes into its range, like
     * a freshly produced or redeployed piece. Returns the defender's shots.
     */
    function interceptions(owner: PlayerId, kind: UnitKind, ready: boolean) {
      const state = field();
      const enemy = other(owner);
      const at = tileXY(owner, 14, 37);
      const point = tileCenter(at.x, at.y);
      let guard: Entity | undefined;
      if (ready) {
        guard = spawnEntity(state, kind, owner, point);
        advance(state, setup + 5);
        expect(isSetUp(state, guard)).toBe(true);
      }
      expect(
        submitCommand(state, {
          type: "launch-drone",
          tick: state.tick,
          playerId: enemy,
          headquartersId: headquarters(state, enemy)!.id,
          tileX: at.x,
          tileY: at.y,
        }).ok,
      ).toBe(true);
      const reach = DEFINITIONS[kind].weapon!.range + 2 * 360;
      const shots = new Set<number>();
      for (let i = 0; i < 400; i++) {
        step(state);
        const drone = state.drones[0];
        if (
          !guard &&
          drone &&
          Math.hypot(drone.x - point.x, drone.y - point.y) <= reach
        ) {
          guard = spawnEntity(state, kind, owner, point);
          if (kind === "machine-gunner")
            expect(isSetUp(state, guard)).toBe(false);
        }
        for (const e of state.events)
          if (e.type === "intercept" && e.entityId === guard?.id)
            shots.add(e.tick);
        if (!state.drones.length && i > 5) break;
      }
      expect(guard).toBeDefined();
      return shots.size;
    }

    it.each([0, 1] as const)(
      "a set-up gunner of player %i shoots a strike drone; an unset one holds fire",
      (owner) => {
        expect(interceptions(owner, "machine-gunner", true)).toBeGreaterThan(0);
        expect(interceptions(owner, "machine-gunner", false)).toBe(0);
        // A rifle that needs no setup still fires the moment it arrives.
        expect(interceptions(owner, "soldier", false)).toBeGreaterThan(0);
      },
    );

    const stations = [tileCenter(10, 7), tileCenter(28, 8)] as const;

    /** A small two-station cable car over a lake, scouted by both sides. */
    function cableCarField() {
      const state = field();
      state.map.terrain.fill(0);
      state.map.cableCar = { stations: [...stations] };
      for (let y = 6; y <= 9; y++)
        for (let x = 11; x <= 27; x++)
          state.map.terrain[y * state.map.width + x] = 2;
      return state;
    }

    /**
     * A set-up gunner of `owner` boards at its own station. Steps until it
     * is in the cabin, so the caller can save, block the landing or wait.
     */
    function boarded(owner: PlayerId) {
      const state = cableCarField();
      const mg = spawnEntity(state, "machine-gunner", owner, stations[owner]);
      advance(state, setup + 5);
      expect(isSetUp(state, mg)).toBe(true);
      expect(
        submitCommand(state, {
          type: "board-cable-car",
          playerId: owner,
          tick: state.tick,
          station: owner,
          entityIds: [mg.id],
        }).ok,
      ).toBe(true);
      for (let i = 0; i < 300; i++) {
        step(state);
        if (state.cableCar?.journey?.passengers.some((p) => p.id === mg.id))
          break;
      }
      expect(state.cableCar?.journey?.passengers.map((p) => p.id)).toEqual([
        mg.id,
      ]);
      return { state, id: mg.id };
    }

    /**
     * Steps until the gunner is back on the ground; returns the tick of the
     * step that unloaded it (the tick counter has moved one past it).
     */
    function landed(state: GameState, id: number): number {
      for (let i = 0; i < 400; i++) {
        step(state);
        if (state.entities.some((e) => e.id === id)) return state.tick - 1;
      }
      throw new Error("the gunner never left the cable car");
    }

    const find = (state: GameState, id: number) =>
      state.entities.find((e) => e.id === id)!;

    it.each([0, 1] as const)(
      "a gunner of player %i sets up again after the ride, not during it",
      (owner) => {
        const { state, id } = boarded(owner);
        const arrived = landed(state, id);
        const mg = find(state, id);
        expect(mg.movedAt).toBe(arrived);
        expect(isSetUp(state, mg)).toBe(false);
        advance(state, arrived + setup - 1 - state.tick);
        expect(isSetUp(state, mg)).toBe(false);
        advance(state, 1);
        expect(isSetUp(state, mg)).toBe(true);
      },
    );

    it.each([0, 1] as const)(
      "a gunner of player %i held by a blocked landing sets up from when it gets off",
      (owner) => {
        const { state, id } = boarded(owner);
        const landing = stations[owner === 0 ? 1 : 0];
        const { tileX, tileY } = {
          tileX: Math.floor(landing.x / TILE),
          tileY: Math.floor(landing.y / TILE),
        };
        const blockers = new Set<number>();
        for (let y = tileY - 2; y <= tileY + 2; y++)
          for (let x = tileX - 2; x <= tileX + 2; x++)
            if (state.map.terrain[y * state.map.width + x] !== 2)
              blockers.add(
                spawnEntity(state, "tank", owner, tileCenter(x, y)).id,
              );
        const arrivesAt = state.cableCar!.journey!.arrivesAt;
        while (state.tick < arrivesAt + 40) step(state);
        expect(state.entities.some((e) => e.id === id)).toBe(false);
        state.entities = state.entities.filter((e) => !blockers.has(e.id));
        const off = landed(state, id);
        expect(off).toBeGreaterThanOrEqual(arrivesAt + 40);
        expect(find(state, id).movedAt).toBe(off);
        expect(isSetUp(state, find(state, id))).toBe(false);
      },
    );

    it.each([0, 1] as const)(
      "a gunner of player %i saved mid-ride continues identically after restoring",
      (owner) => {
        const { state, id } = boarded(owner);
        step(state);
        const restored = restore(serialize(state));
        for (const game of [state, restored]) landed(game, id);
        advance(state, setup + 5);
        advance(restored, setup + 5);
        expect(hashState(restored)).toBe(hashState(state));
        expect(isSetUp(restored, find(restored, id))).toBe(true);
      },
    );

    it("validates a riding gunner's saved setup tick like any other unit's", () => {
      const { state, id } = boarded(0);
      step(state);
      const snapshot = JSON.parse(serialize(state));
      const rider = (s: GameState) =>
        s.cableCar!.journey!.passengers.find((e: Entity) => e.id === id)!;
      const corrupt = (value: unknown) => () => {
        const copy = structuredClone(snapshot);
        rider(copy).movedAt = value as number;
        return restore(JSON.stringify(copy));
      };
      expect(corrupt(snapshot.tick + 1)).toThrow();
      expect(corrupt(-1)).toThrow();
      expect(corrupt(1.5)).toThrow();
      expect(corrupt("0")).toThrow();
      // An older snapshot without the field restores, and the ride still
      // ends with the gunner setting up from where it gets off.
      const legacy = structuredClone(snapshot);
      delete rider(legacy).movedAt;
      const restored = restore(JSON.stringify(legacy));
      expect(rider(restored).movedAt).toBe(restored.tick);
      const arrived = landed(restored, id);
      expect(find(restored, id).movedAt).toBe(arrived);
    });
  });
});
