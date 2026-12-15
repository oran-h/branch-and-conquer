import { describe, expect, it } from "vitest";
import type {
  Entity,
  EntityKind,
  GameState,
  PlayerId,
  UnitDefinition,
} from "@bac/shared";
import { DEFINITIONS, tileCenter, validateDefinitions } from "@bac/content";
import {
  autoTargetable,
  canTarget,
  createGame,
  hashState,
  headquarters,
  orderTargetCheck,
  restore,
  serialize,
  spawnEntity,
  step,
  submitCommand,
} from "@bac/simulation";
import { exploreAll } from "./explore";

const kinds = Object.keys(DEFINITIONS) as EntityKind[];
const armed = kinds.filter((kind) => DEFINITIONS[kind].weapon !== undefined);

/** The definitions with one kind's entry changed. */
const withKind = (kind: EntityKind, change: Partial<UnitDefinition>) => ({
  ...DEFINITIONS,
  [kind]: { ...DEFINITIONS[kind], ...change },
});

describe("the UAV's altitude (#589)", () => {
  it("is out of reach of every weapon except the Attack Helicopter and the Iron Dome", () => {
    const reach = armed.filter((kind) => canTarget({ kind }, { kind: "uav" }));
    expect(reach.sort()).toEqual(["aircraft", "iron-dome"]);
  });

  it("leaves every other flyer reachable as before", () => {
    // Turrets, Flak Trucks and the Iron Dome still answer the Attack
    // Helicopter; only the Helicopter and the Iron Dome also reach the UAV.
    for (const kind of ["turret", "flak-truck", "iron-dome"] as const)
      expect(canTarget({ kind }, { kind: "aircraft" }), kind).toBe(true);
    expect(canTarget({ kind: "flak-truck" }, { kind: "uav" })).toBe(false);
    expect(canTarget({ kind: "turret" }, { kind: "uav" })).toBe(false);
  });

  it("strikes the ground only", () => {
    expect(canTarget({ kind: "uav" }, { kind: "tank" })).toBe(true);
    expect(canTarget({ kind: "uav" }, { kind: "headquarters" })).toBe(true);
    expect(canTarget({ kind: "uav" }, { kind: "aircraft" })).toBe(false);
    expect(canTarget({ kind: "uav" }, { kind: "uav" })).toBe(false);
  });

  it("rejects a high flyer on the ground, a reach without anti-air and a bad load", () => {
    expect(() =>
      validateDefinitions(withKind("tank", { highAltitude: true })),
    ).toThrow("Invalid tank.highAltitude");
    expect(() =>
      validateDefinitions(withKind("turret", { reachesHighAltitude: true })),
    ).not.toThrow();
    expect(() =>
      validateDefinitions(
        withKind("artillery", {
          targets: ["ground"],
          reachesHighAltitude: true,
        }),
      ),
    ).toThrow("Invalid artillery.reachesHighAltitude");
    for (const munitions of [
      { load: 0, rearmTicks: 300 },
      { load: 15, rearmTicks: 0 },
      { load: 1.5, rearmTicks: 300 },
    ])
      expect(() => validateDefinitions(withKind("uav", { munitions }))).toThrow(
        "Invalid uav.munitions",
      );
  });
});

describe("the UAV holds fire (#589)", () => {
  it("never picks a target by itself", () => {
    for (const kind of kinds)
      expect(autoTargetable("uav", kind), kind).toBe(false);
  });

  it("accepts an ordered ground target and refuses an air one with a reason", () => {
    for (const kind of ["soldier", "tank", "headquarters"] as const)
      expect(orderTargetCheck("uav", kind), kind).toEqual({ ok: true });
    expect(orderTargetCheck("uav", "aircraft")).toEqual({
      ok: false,
      reason: "The UAV strikes ground targets only.",
    });
  });
});

const UAV = DEFINITIONS.uav;
const LOAD = UAV.munitions!;

/** Both headquarters on an explored battlefield, nothing else. */
function battlefield(): GameState {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return exploreAll(state);
}

function place(
  state: GameState,
  kind: EntityKind,
  owner: PlayerId,
  tileX: number,
  tileY: number,
): Entity {
  const entity = spawnEntity(state, kind, owner, tileCenter(tileX, tileY));
  entity.order = { type: "idle" };
  return entity;
}

const run = (state: GameState, ticks: number) => {
  for (let i = 0; i < ticks; i++) step(state);
};

/**
 * Counts `id`'s shots as they happen. A shot event stays in `state.events`
 * for a while for the presentation, so each one is counted once, by tick.
 */
const tick = (
  state: GameState,
  id: number,
  count: { shots: number; seen?: Set<number> },
) => {
  step(state);
  count.seen ??= new Set();
  for (const e of state.events)
    if (e.type === "shot" && e.entityId === id && !count.seen.has(e.tick)) {
      count.seen.add(e.tick);
      count.shots++;
    }
};

const order = (state: GameState, uav: Entity, command: object) =>
  submitCommand(state, {
    playerId: uav.owner,
    tick: state.tick,
    entityIds: [uav.id],
    ...command,
  } as Parameters<typeof submitCommand>[1]);

describe("a UAV in flight (#589)", () => {
  it("starts with a full load and holds fire beside an enemy", () => {
    const state = battlefield();
    const uav = place(state, "uav", 0, 30, 30);
    const tank = place(state, "tank", 1, 31, 30);
    tank.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
    expect(uav.uav?.munitions).toBe(LOAD.load);
    const count = { shots: 0 };
    for (let i = 0; i < 200; i++) tick(state, uav.id, count);
    expect(count.shots).toBe(0);
    expect(tank.health).toBe(tank.maxHealth);
    expect(uav.uav?.munitions).toBe(LOAD.load);
  });

  it("flies to a move order's point and then circles it", () => {
    const state = battlefield();
    const uav = place(state, "uav", 0, 20, 30);
    const center = tileCenter(30, 24);
    expect(order(state, uav, { type: "move", destination: center })).toEqual({
      ok: true,
    });
    for (let i = 0; i < 400 && !uav.uav?.loiter; i++) step(state);
    expect(uav.uav?.loiter).toEqual(center);
    expect(uav.order).toEqual({ type: "idle" });
    const seen = new Set<string>();
    for (let i = 0; i < 400; i++) {
      step(state);
      seen.add(`${uav.x},${uav.y}`);
      expect(Math.hypot(uav.x - center.x, uav.y - center.y)).toBeLessThan(3300);
    }
    // It keeps moving round the circle rather than hovering.
    expect(seen.size).toBeGreaterThan(100);
  });

  it("fires at an ordered target, one munition per shot", () => {
    const state = battlefield();
    const uav = place(state, "uav", 0, 30, 30);
    const hq = headquarters(state, 1)!;
    hq.health = hq.maxHealth = 100000;
    expect(order(state, uav, { type: "attack", targetId: hq.id })).toEqual({
      ok: true,
    });
    const count = { shots: 0 };
    for (let i = 0; i < 600 && count.shots < 5; i++) {
      tick(state, uav.id, count);
      expect(uav.uav!.munitions).toBe(LOAD.load - count.shots);
    }
    expect(count.shots).toBe(5);
    expect(hq.health).toBeLessThan(hq.maxHealth);
  });

  it("flies home after its last munition, rearms there and returns to its circle", () => {
    const state = battlefield();
    const uav = place(state, "uav", 0, 30, 24);
    uav.uav!.loiter = tileCenter(30, 24);
    const enemy = headquarters(state, 1)!;
    enemy.health = enemy.maxHealth = 100000;
    order(state, uav, { type: "attack", targetId: enemy.id });
    const count = { shots: 0 };
    for (let i = 0; i < 3000 && count.shots < LOAD.load; i++)
      tick(state, uav.id, count);
    expect(count.shots).toBe(LOAD.load);
    expect(uav.uav).toMatchObject({ munitions: 0, returning: true });
    // No 16th shot: it is on its way home.
    const home = headquarters(state, 0)!;
    for (let i = 0; i < 3000 && uav.uav!.rearmUntil === null; i++)
      tick(state, uav.id, count);
    expect(Math.hypot(uav.x - home.x, uav.y - home.y)).toBeLessThan(200);
    const until = uav.uav!.rearmUntil!;
    expect(until - state.tick).toBe(LOAD.rearmTicks - 1);
    // Exactly the rearm time: still empty on the last tick before it ends.
    while (state.tick < until) tick(state, uav.id, count);
    expect(uav.uav!.munitions).toBe(0);
    tick(state, uav.id, count);
    expect(uav.uav).toMatchObject({
      munitions: LOAD.load,
      returning: false,
      rearmUntil: null,
    });
    // Never a 16th shot on the way home or while rearming.
    expect(count.shots).toBe(LOAD.load);
    // Back to its circle.
    for (let i = 0; i < 1500; i++) step(state);
    const center = tileCenter(30, 24);
    expect(Math.hypot(uav.x - center.x, uav.y - center.y)).toBeLessThan(3300);
  });

  it("keeps circling with what it has when its headquarters is gone", () => {
    const state = battlefield();
    const uav = place(state, "uav", 0, 30, 24);
    uav.uav!.loiter = tileCenter(30, 24);
    uav.uav!.munitions = 0;
    uav.uav!.returning = true;
    state.entities = state.entities.filter(
      (e) => !(e.kind === "headquarters" && e.owner === 0),
    );
    step(state);
    expect(uav.uav).toMatchObject({ returning: false, munitions: 0 });
  });

  it("is shot down by a helicopter and an Iron Dome, and ignored by a Turret", () => {
    const fight = (kind: EntityKind) => {
      const state = battlefield();
      const uav = place(state, "uav", 0, 30, 30);
      uav.health = uav.maxHealth;
      const defender = place(state, kind, 1, 31, 31);
      defender.construction = 0;
      run(state, 300);
      return uav.health <= 0 || !state.entities.includes(uav);
    };
    expect(fight("aircraft")).toBe(true);
    expect(fight("iron-dome")).toBe(true);
    expect(fight("turret")).toBe(false);
    expect(fight("soldier")).toBe(false);
  });

  it("is deterministic: the same orders give the same game", () => {
    const play = () => {
      const state = battlefield();
      const uav = place(state, "uav", 0, 20, 30);
      order(state, uav, { type: "move", destination: tileCenter(40, 20) });
      run(state, 300);
      const hq = headquarters(state, 1)!;
      order(state, uav, { type: "attack", targetId: hq.id });
      run(state, 600);
      return hashState(state);
    };
    expect(play()).toBe(play());
  });
});

describe("sending a UAV home early (#589)", () => {
  /** A UAV of blue's that has fired some of its load, circling a point. */
  function spent(state: GameState, munitions = 9): Entity {
    const uav = place(state, "uav", 0, 30, 24);
    uav.uav!.loiter = tileCenter(30, 24);
    uav.uav!.munitions = munitions;
    return uav;
  }

  it("refuses what cannot rearm, with a reason", () => {
    const state = battlefield();
    const full = place(state, "uav", 0, 30, 24);
    const red = place(state, "uav", 1, 40, 20);
    red.uav!.munitions = 3;
    const tank = place(state, "tank", 0, 20, 30);
    const rearm = (entityIds: unknown) =>
      submitCommand(state, {
        type: "rearm",
        playerId: 0,
        tick: state.tick,
        entityIds,
      } as Parameters<typeof submitCommand>[1]);
    expect(rearm([full.id])).toEqual({
      ok: false,
      reason: "The UAV is fully armed.",
    });
    expect(rearm([red.id])).toEqual({ ok: false, reason: "Select your UAV." });
    expect(rearm([tank.id])).toEqual({ ok: false, reason: "Select your UAV." });
    expect(rearm([])).toEqual({ ok: false, reason: "Select your UAV." });
    const half = spent(state);
    expect(rearm([half.id])).toEqual({ ok: true });
    step(state);
    expect(rearm([half.id])).toEqual({
      ok: false,
      reason: "The UAV is already rearming.",
    });
    state.entities = state.entities.filter(
      (e) => !(e.kind === "headquarters" && e.owner === 0),
    );
    const other = spent(state);
    expect(rearm([other.id])).toEqual({
      ok: false,
      reason: "No headquarters to rearm at.",
    });
  });

  it("flies home, refills to a full load and returns to its circle", () => {
    const state = battlefield();
    const uav = spent(state);
    order(state, uav, { type: "rearm" });
    step(state);
    expect(uav.uav).toMatchObject({ returning: true, munitions: 9 });
    for (let i = 0; i < 4000 && uav.uav!.returning; i++) step(state);
    expect(uav.uav).toMatchObject({
      returning: false,
      munitions: LOAD.load,
      rearmUntil: null,
    });
    for (let i = 0; i < 1500; i++) step(state);
    const center = tileCenter(30, 24);
    expect(Math.hypot(uav.x - center.x, uav.y - center.y)).toBeLessThan(3300);
  });

  it("is called back by a new order before its rearm begins", () => {
    const state = battlefield();
    const uav = spent(state);
    order(state, uav, { type: "rearm" });
    run(state, 5);
    expect(uav.uav!.returning).toBe(true);
    const point = tileCenter(36, 24);
    order(state, uav, { type: "move", destination: point });
    step(state);
    expect(uav.uav).toMatchObject({ returning: false, munitions: 9 });
    for (let i = 0; i < 600 && uav.order.type === "move"; i++) step(state);
    expect(uav.uav!.loiter).toEqual(point);
  });

  it("is called back by Stop before its rearm begins, and keeps circling", () => {
    const state = battlefield();
    const uav = spent(state, 14);
    order(state, uav, { type: "rearm" });
    run(state, 5);
    expect(uav.uav).toMatchObject({ returning: true, rearmUntil: null });
    order(state, uav, { type: "stop" });
    step(state);
    expect(uav.uav).toMatchObject({ returning: false, munitions: 14 });
    // It no longer heads home: it flies its circle again instead.
    const home = headquarters(state, 0)!;
    const gap = () => Math.hypot(uav.x - home.x, uav.y - home.y);
    run(state, 40);
    const center = tileCenter(30, 24);
    expect(Math.hypot(uav.x - center.x, uav.y - center.y)).toBeLessThan(3300);
    expect(gap()).toBeGreaterThan(5000);
    expect(uav.uav).toMatchObject({ returning: false, rearmUntil: null });
  });

  it("is not stopped out of its empty-load return or a rearm that has begun", () => {
    const state = battlefield();
    const empty = spent(state, 0);
    empty.uav!.returning = true;
    order(state, empty, { type: "stop" });
    step(state);
    expect(empty.uav!.returning).toBe(true);
    const rearming = spent(state, 9);
    rearming.uav!.returning = true;
    rearming.uav!.rearmUntil = state.tick + 100;
    order(state, rearming, { type: "stop" });
    step(state);
    expect(rearming.uav).toMatchObject({ returning: true, munitions: 9 });
  });
});

describe("a UAV in a snapshot (#589)", () => {
  type Stage = "firing" | "flying home" | "rearming";
  const reached: Record<Stage, (uav: Entity["uav"] & object) => boolean> = {
    firing: (u) => u.munitions > 0 && u.munitions < LOAD.load,
    "flying home": (u) => u.returning && u.rearmUntil === null,
    rearming: (u) => u.rearmUntil !== null,
  };

  /** Blue's UAV firing at red's headquarters, stepped until `stage`. */
  function midway(stage: Stage): GameState {
    const state = battlefield();
    const uav = place(state, "uav", 0, 30, 24);
    uav.uav!.loiter = tileCenter(30, 24);
    const hq = headquarters(state, 1)!;
    hq.health = hq.maxHealth = 100000;
    order(state, uav, { type: "attack", targetId: hq.id });
    for (let i = 0; i < 5000 && !reached[stage](uav.uav!); i++) step(state);
    expect(reached[stage](uav.uav!), stage).toBe(true);
    return state;
  }

  it.each(["firing", "flying home", "rearming"] as const)(
    "continues identically from a snapshot taken while %s",
    (stage) => {
      const state = midway(stage);
      const copy = restore(serialize(state));
      expect(hashState(copy)).toBe(hashState(state));
      run(state, 800);
      run(copy, 800);
      expect(hashState(copy)).toBe(hashState(state));
    },
  );

  it("refuses a UAV state the game cannot produce", () => {
    const text = serialize(midway("rearming"));
    const edited = (edit: (uav: Record<string, unknown>) => void) => {
      const snapshot = JSON.parse(text);
      const entity = snapshot.entities.find(
        (e: { kind: string }) => e.kind === "uav",
      );
      edit(entity.uav);
      return () => restore(JSON.stringify(snapshot));
    };
    expect(edited(() => {})).not.toThrow();
    for (const edit of [
      (u: Record<string, unknown>) => (u.munitions = LOAD.load + 1),
      (u: Record<string, unknown>) => (u.munitions = -1),
      (u: Record<string, unknown>) => (u.loiterStep = 12),
      (u: Record<string, unknown>) => (u.loiter = { x: -1, y: 0 }),
      (u: Record<string, unknown>) => (u.returning = "yes"),
      (u: Record<string, unknown>) => (u.rearmUntil = 5),
      (u: Record<string, unknown>) => (u.extra = 1),
    ])
      expect(edited(edit)).toThrow("Unsupported or invalid snapshot");
    // A UAV state on another kind is refused too.
    const snapshot = JSON.parse(text);
    snapshot.entities.find(
      (e: { kind: string }) => e.kind === "headquarters",
    ).uav = { munitions: 1 };
    expect(() => restore(JSON.stringify(snapshot))).toThrow(
      "Unsupported or invalid snapshot",
    );
  });
});

describe("telling a player why the UAV cannot be hit (#589)", () => {
  /** Blue's `kind` ordered to attack red's UAV, both on explored ground. */
  function order(kind: EntityKind) {
    const state = battlefield();
    const uav = place(state, "uav", 1, 31, 30);
    const unit = place(state, kind, 0, 30, 30);
    unit.construction = 0;
    return submitCommand(state, {
      type: "attack",
      playerId: 0,
      tick: state.tick,
      entityIds: [unit.id],
      targetId: uav.id,
    });
  }
  const tooHigh =
    "The UAV flies too high: only Attack Helicopters and Iron Domes can reach it.";

  it.each(["flak-truck", "soldier", "tank"] as const)(
    "refuses a %s with the altitude reason, anti-air included",
    (kind) => {
      expect(order(kind)).toEqual({ ok: false, reason: tooHigh });
    },
  );

  it("accepts the Attack Helicopter's order", () => {
    expect(order("aircraft")).toEqual({ ok: true });
  });

  it("keeps the ordinary reasons for every other flyer and ground target", () => {
    const state = battlefield();
    const heli = place(state, "aircraft", 1, 31, 30);
    const soldier = place(state, "soldier", 0, 30, 30);
    expect(
      submitCommand(state, {
        type: "attack",
        playerId: 0,
        tick: state.tick,
        entityIds: [soldier.id],
        targetId: heli.id,
      }),
    ).toEqual({
      ok: false,
      reason: "Selected units cannot attack air targets.",
    });
  });
});
