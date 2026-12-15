import { describe, expect, it } from "vitest";
import {
  createGame,
  hashState,
  observe,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import type { Entity, GameState, PlayerId, Point } from "@bac/shared";
import { RETALIATION_TICKS, tileCenter } from "@bac/content";
import { advance } from "./index";
import { exploreAll } from "./explore";

/**
 * Headquarters only, map explored by both sides: these scenarios measure
 * retaliation, not scouting (fog cases below start unexplored).
 */
function emptyField(explored = true): GameState {
  const state = createGame(1);
  if (explored) exploreAll(state);
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return state;
}

const other = (owner: PlayerId): PlayerId => (owner === 0 ? 1 : 0);

/**
 * A Sentinel (range 3000) and an enemy Tank (range 3500) 3500 apart: the
 * Tank can shoot the Sentinel, the Sentinel cannot shoot back from there.
 */
function outranged(owner: PlayerId, explored = true) {
  const state = emptyField(explored);
  const sentinel = spawnEntity(state, "soldier", owner, tileCenter(15, 10));
  const tank = spawnEntity(state, "tank", other(owner), {
    x: sentinel.x + 3500,
    y: sentinel.y,
  });
  return { state, sentinel, tank };
}

const alive = (state: GameState, id: number) =>
  state.entities.find((e) => e.id === id);

/** The player's own order to `unit`: Stop, or a move to `destination`. */
const order = (state: GameState, unit: Entity, destination?: Point) =>
  submitCommand(
    state,
    destination
      ? {
          type: "move",
          playerId: unit.owner,
          tick: state.tick,
          entityIds: [unit.id],
          destination,
        }
      : {
          type: "stop",
          playerId: unit.owner,
          tick: state.tick,
          entityIds: [unit.id],
        },
  );

describe("retaliation against attackers beyond weapon range", () => {
  it.each([0, 1] as const)(
    "an idle Sentinel of player %i closes in on an outranging Tank and fires back",
    (owner) => {
      const { state, sentinel, tank } = outranged(owner);
      const start = sentinel.x;
      advance(state, 40);
      const after = alive(state, sentinel.id);
      // Before the fix it stood still and died after 46 ticks with the Tank untouched.
      expect(after).toBeDefined();
      expect(after!.x).toBeGreaterThan(start);
      expect(after!.order.type).toBe("idle");
      expect(after!.lastAttackerId).toBe(tank.id);
      expect(alive(state, tank.id)!.health).toBeLessThan(tank.maxHealth);
    },
  );

  it("an idle Sentinel advances on spotted long-range Artillery instead of dying in place", () => {
    const state = emptyField();
    const sentinel = spawnEntity(state, "soldier", 0, tileCenter(10, 10));
    const artillery = spawnEntity(state, "artillery", 1, tileCenter(19, 10));
    // Red's spotter sees the Sentinel (sight 5000) without reaching it (3000).
    spawnEntity(state, "soldier", 1, tileCenter(10, 14));
    const gap = () => artillery.x - alive(state, sentinel.id)!.x;
    const before = gap();
    advance(state, 2);
    expect(alive(state, sentinel.id)!.lastAttackerId).toBe(artillery.id);
    advance(state, 60);
    expect(gap()).toBeLessThan(before - 2000);
  });

  it("an attack-moving Sentinel answers a hit from beyond its search range", () => {
    const state = emptyField();
    const sentinel = spawnEntity(state, "soldier", 0, tileCenter(10, 10));
    // Attack-move searches 2000 beyond the 3000 range; Artillery is 8000 away.
    const artillery = spawnEntity(state, "artillery", 1, {
      x: sentinel.x + 8000,
      y: sentinel.y,
    });
    sentinel.order = {
      type: "attack-move",
      destination: { x: sentinel.x, y: sentinel.y - 8000 },
    };
    // A hit received while advancing (the Artillery case above shows a real one).
    sentinel.lastAttackerId = artillery.id;
    sentinel.lastAttackedTick = state.tick;
    advance(state, 40);
    const after = alive(state, sentinel.id)!;
    expect(after.order.type).toBe("attack-move");
    expect(artillery.x - after.x).toBeLessThan(8000 - 1500);
  });

  it("an idle Sentinel answers a Turret that outranges it", () => {
    const state = emptyField();
    const sentinel = spawnEntity(state, "soldier", 0, tileCenter(15, 10));
    const turret = spawnEntity(state, "turret", 1, {
      x: sentinel.x + 3700,
      y: sentinel.y,
    });
    const start = sentinel.x;
    advance(state, 20);
    expect(alive(state, sentinel.id)?.x).toBeGreaterThan(start);
    expect(alive(state, sentinel.id)?.lastAttackerId).toBe(turret.id);
  });

  it("an ordinary move order keeps the player's intent and does not chase", () => {
    const { state, sentinel } = outranged(0);
    const destination = { x: sentinel.x - 6000, y: sentinel.y };
    sentinel.order = { type: "move", destination };
    advance(state, 30);
    const after = alive(state, sentinel.id)!;
    expect(after.order.type).toBe("move");
    expect(after.x).toBeLessThan(tileCenter(15, 10).x);
  });

  it("an escort stays with its Harvester instead of chasing", () => {
    const state = emptyField();
    const harvester = spawnEntity(state, "harvester", 0, tileCenter(15, 12));
    harvester.order = { type: "idle" };
    const sentinel = spawnEntity(state, "soldier", 0, tileCenter(15, 10));
    sentinel.order = { type: "escort", targetId: harvester.id };
    spawnEntity(state, "tank", 1, { x: sentinel.x + 3500, y: sentinel.y });
    const start = sentinel.x;
    advance(state, 30);
    expect(alive(state, sentinel.id)).toBeDefined();
    expect(alive(state, sentinel.id)!.x).toBe(start);
  });

  it("an enemy inside the unit's own range is still chosen before the remembered attacker", () => {
    const { state, sentinel, tank } = outranged(0);
    sentinel.lastAttackerId = tank.id;
    sentinel.lastAttackedTick = state.tick;
    const near = spawnEntity(state, "soldier", 1, {
      x: sentinel.x - 2000,
      y: sentinel.y,
    });
    tank.order = { type: "move", destination: { x: tank.x, y: tank.y } };
    step(state);
    expect(alive(state, near.id)!.health).toBeLessThan(near.maxHealth);
  });

  it("stops chasing once the attacker has not fired for RETALIATION_TICKS", () => {
    const { state, sentinel, tank } = outranged(0);
    // The Tank fired long ago and now stands beyond its own range.
    tank.x = sentinel.x + 4500;
    state.tick = RETALIATION_TICKS + 10;
    sentinel.lastAttackerId = tank.id;
    sentinel.lastAttackedTick = state.tick - RETALIATION_TICKS - 1;
    const start = sentinel.x;
    advance(state, 20);
    expect(alive(state, sentinel.id)!.x).toBe(start);
  });

  it.each([
    [
      "removed",
      (state: GameState, tank: Entity) => {
        state.entities = state.entities.filter((e) => e.id !== tank.id);
      },
    ],
    [
      "at zero health this tick",
      (_: GameState, tank: Entity) => {
        tank.health = 0;
      },
    ],
  ])("ignores a remembered attacker that is %s", (_, kill) => {
    const { state, sentinel, tank } = outranged(0);
    tank.x = sentinel.x + 4500;
    sentinel.lastAttackerId = tank.id;
    sentinel.lastAttackedTick = state.tick;
    kill(state, tank);
    const start = sentinel.x;
    step(state);
    expect(alive(state, sentinel.id)!.x).toBe(start);
  });

  it("does not remember mine or airstrike damage as an attacker", () => {
    const state = emptyField();
    const sentinel = spawnEntity(state, "soldier", 0, tileCenter(15, 10));
    state.mines.push({ owner: 1, tileX: 15, tileY: 10 });
    step(state);
    expect(sentinel.health).toBeLessThan(sentinel.maxHealth);
    expect(sentinel.lastAttackerId).toBeNull();
  });
});

describe("the player's orders end a chase", () => {
  it.each([0, 1] as const)(
    "Stop during a chase keeps a unit of player %i in place",
    (owner) => {
      const { state, sentinel } = outranged(owner);
      // Stop right after the first hit, while the Tank is still out of reach.
      advance(state, 2);
      expect(alive(state, sentinel.id)!.lastAttackerId).not.toBeNull();
      expect(order(state, sentinel).ok).toBe(true);
      step(state);
      const held = sentinel.x;
      advance(state, 5);
      // The Tank keeps firing, which is a new hit, but not before its reload.
      expect(alive(state, sentinel.id)!.x).toBe(held);
    },
  );

  it("a retreat that ends inside the memory window does not turn back", () => {
    const { state, sentinel, tank } = outranged(0);
    advance(state, 3);
    const destination = { x: sentinel.x - 3000, y: sentinel.y };
    expect(order(state, sentinel, destination).ok).toBe(true);
    // The retreat finishes well within RETALIATION_TICKS of the last hit.
    advance(state, 60);
    const after = alive(state, sentinel.id)!;
    expect(after.order.type).toBe("idle");
    // `after` is the live entity, so keep the coordinate, not the object.
    const held = after.x;
    advance(state, 40);
    // Out of the Tank's range, nothing new hits it, so it stays put.
    expect(alive(state, sentinel.id)!.x).toBe(held);
    expect(tank.x).toBeGreaterThan(held + 3500);
  });
});

describe("retaliation under fog of war", () => {
  it.each([0, 1] as const)(
    "a unit of player %i does not chase an attacker on unexplored ground",
    (owner) => {
      const { state, sentinel, tank } = outranged(owner, false);
      sentinel.lastAttackerId = tank.id;
      sentinel.lastAttackedTick = state.tick;
      tank.x = sentinel.x + 9000;
      const start = sentinel.x;
      advance(state, 10);
      expect(alive(state, sentinel.id)!.x).toBe(start);
    },
  );

  it.each([0, 1] as const)(
    "player %i's observation hides the id of an attacker it cannot see",
    (owner) => {
      const { state, sentinel, tank } = outranged(owner, false);
      sentinel.lastAttackerId = tank.id;
      sentinel.lastAttackedTick = state.tick;
      tank.x = sentinel.x + 9000;
      const own = observe(state, owner).entities.find(
        (e) => e.id === sentinel.id,
      )!;
      expect(own.lastAttackerId).toBeNull();
      expect(own.lastAttackedTick).toBe(-1);
      // The authoritative state is unchanged, and an explored attacker shows.
      expect(sentinel.lastAttackerId).toBe(tank.id);
      exploreAll(state);
      expect(
        observe(state, owner).entities.find((e) => e.id === sentinel.id)!
          .lastAttackerId,
      ).toBe(tank.id);
    },
  );
});

describe("retaliation snapshots", () => {
  it("continues a chase identically after serialize and restore", () => {
    const { state } = outranged(0);
    advance(state, 15);
    const copy = restore(serialize(state));
    advance(state, 40);
    advance(copy, 40);
    expect(hashState(copy)).toBe(hashState(state));
  });

  it("restores snapshots made before retaliation with an empty memory", () => {
    const { state } = outranged(0);
    advance(state, 5);
    const old = JSON.parse(serialize(state)) as GameState;
    for (const entity of old.entities) {
      delete (entity as Partial<typeof entity>).lastAttackerId;
      delete (entity as Partial<typeof entity>).lastAttackedTick;
    }
    const restored = restore(JSON.stringify(old));
    expect(
      restored.entities.every(
        (e) => e.lastAttackerId === null && e.lastAttackedTick === -1,
      ),
    ).toBe(true);
  });

  it.each([
    ["a fractional attacker ID", { lastAttackerId: 1.5 }],
    ["a non-positive attacker ID", { lastAttackerId: 0 }],
    ["a string tick", { lastAttackedTick: "3" }],
    ["a tick in the future", { lastAttackedTick: 10_000 }],
    ["a tick below -1", { lastAttackedTick: -2 }],
  ])("rejects a snapshot with %s", (_, patch) => {
    const { state } = outranged(0);
    const snapshot = JSON.parse(serialize(state)) as GameState;
    Object.assign(snapshot.entities[0]!, patch);
    expect(() => restore(JSON.stringify(snapshot))).toThrow(
      "Unsupported or invalid snapshot",
    );
  });
});

describe("retaliation follows the shared weapon eligibility rule", () => {
  /**
   * An enemy Attack Helicopter rocketing a ground unit from 2500 away: well
   * inside Artillery's own range and sight, so only the weapon rule (Artillery
   * and Sentinels fire at ground targets only) keeps them from answering.
   */
  function raid(owner: PlayerId, kind: "artillery" | "soldier") {
    const state = emptyField();
    const victim = spawnEntity(state, kind, owner, tileCenter(15, 10));
    const aircraft = spawnEntity(state, "aircraft", other(owner), {
      x: victim.x + 2500,
      y: victim.y,
    });
    aircraft.order = { type: "attack", targetId: victim.id };
    return { state, victim, aircraft };
  }

  it.each([0, 1] as const)(
    "Artillery of player %i never shoots the Aircraft that shot it",
    (owner) => {
      const { state, victim, aircraft } = raid(owner, "artillery");
      const start = victim.x;
      let hit = false;
      for (let t = 0; t < 120 && alive(state, victim.id); t++) {
        advance(state, 1);
        const gun = alive(state, victim.id);
        if (gun?.lastAttackerId === aircraft.id) hit = true;
        // Not once over the raid: no damage and no shot from the gun.
        expect(aircraft.health).toBe(aircraft.maxHealth);
        expect(
          state.events.some(
            (e) => e.type === "shot" && e.entityId === victim.id,
          ),
        ).toBe(false);
        // Nor does the gun drive after a flyer it cannot hit.
        if (gun) expect(gun.x).toBe(start);
      }
      expect(hit).toBe(true);
    },
  );

  it.each([0, 1] as const)(
    "a Sentinel of player %i does not chase the Aircraft that shot it",
    (owner) => {
      const { state, victim, aircraft } = raid(owner, "soldier");
      const start = victim.x;
      advance(state, 3);
      const sentinel = alive(state, victim.id)!;
      expect(sentinel.lastAttackerId).toBe(aircraft.id);
      advance(state, 20);
      expect(alive(state, victim.id)?.x ?? start).toBe(start);
      expect(aircraft.health).toBe(aircraft.maxHealth);
    },
  );

  it.each([0, 1] as const)(
    "a legal answer still works: a Sentinel of player %i closes on the Tank beside the raid",
    (owner) => {
      const { state, sentinel, tank } = outranged(owner);
      const start = sentinel.x;
      advance(state, 40);
      expect(alive(state, sentinel.id)!.x).toBeGreaterThan(start);
      expect(alive(state, tank.id)!.health).toBeLessThan(tank.maxHealth);
    },
  );
});
