import { describe, expect, it } from "vitest";
import type {
  Entity,
  EntityKind,
  GameState,
  PlayerId,
  UnitDefinition,
} from "@bac/shared";
import {
  DEFINITIONS,
  TARGET_RULES,
  UNIT_KINDS,
  isInfantry,
  tileCenter,
  validateDefinitions,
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
import { exploreAll } from "./explore";
import {
  clearRally,
  destinationOf,
  match,
  near,
  produce,
  setRally,
} from "./category-rally-helpers";

// The Attack Dog (#423): a cheap, fast, fragile unit whose bite pins enemy
// infantry for a short, fixed time.

const DOG = DEFINITIONS["attack-dog"];

const withKind = (kind: EntityKind, change: Partial<UnitDefinition>) => ({
  ...DEFINITIONS,
  [kind]: { ...DEFINITIONS[kind], ...change },
});

describe("the Attack Dog's definition (#423)", () => {
  it("is a cheap, fast, fragile combat unit that bites infantry only", () => {
    expect(UNIT_KINDS).toContain("attack-dog");
    expect(DOG.behavior).toBe("combat");
    expect(DOG.cost).toBeLessThan(DEFINITIONS.soldier.cost);
    expect(DOG.movement!.speed).toBeGreaterThan(
      DEFINITIONS.soldier.movement!.speed,
    );
    expect(DOG.health).toBeLessThan(DEFINITIONS.soldier.health);
    expect(DOG.pin).toEqual({ ticks: 60, immunityTicks: 160 });
    expect(TARGET_RULES["attack-dog"]).toMatchObject({
      automatic: ["infantry"],
      ordered: ["infantry"],
    });
    // A dog is not infantry, so another dog never pins it.
    expect(isInfantry("attack-dog")).toBe(false);
  });

  it("rejects a pin on a weapon that cannot hit the ground or has no time", () => {
    expect(() => validateDefinitions(DEFINITIONS)).not.toThrow();
    for (const change of [
      { targets: ["air"] as UnitDefinition["targets"] },
      { pin: { ticks: 0, immunityTicks: 160 } },
      { pin: { ticks: 60, immunityTicks: -1 } },
      { pin: { ticks: 1.5, immunityTicks: 160 } },
    ])
      expect(
        () => validateDefinitions(withKind("attack-dog", change)),
        JSON.stringify(change),
      ).toThrow("Invalid attack-dog.pin");
    expect(() =>
      validateDefinitions(
        withKind("turret", { pin: { ticks: 60, immunityTicks: 160 } }),
      ),
    ).toThrow("Invalid turret.pin");
  });
});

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

/** A dog of `owner` one tile from an enemy Sentinel in open ground mid-map. */
function duel(owner: PlayerId) {
  const state = battlefield();
  const enemy = (1 - owner) as PlayerId;
  const soldier = place(state, "soldier", enemy, 36, 24);
  const dog = place(state, "attack-dog", owner, 37, 24);
  dog.order = { type: "attack", targetId: soldier.id };
  return { state, dog, soldier };
}

/** Steps until `target` is pinned, returning the tick the bite landed on. */
function untilPinned(state: GameState, target: Entity): number {
  for (let i = 0; i < 400; i++) {
    const tick = state.tick;
    step(state);
    if ((target.pinnedUntil ?? 0) > tick) return tick;
  }
  throw new Error("never pinned");
}

describe("an Attack Dog's bite (#423)", () => {
  it.each([0, 1] as const)(
    "pins enemy infantry for 3 s while it keeps firing, then lets it walk on (owner %i)",
    (owner) => {
      const { state, dog, soldier } = duel(owner);
      dog.health = 10_000; // Outlast the Sentinel's return fire.
      const bitten = untilPinned(state, soldier);
      const pin = DOG.pin!;
      expect(soldier.pinnedUntil).toBe(bitten + pin.ticks);
      expect(soldier.pinImmuneUntil).toBe(
        bitten + pin.ticks + pin.immunityTicks,
      );
      expect(soldier.health).toBeLessThan(soldier.maxHealth);
      // It keeps firing back while pinned.
      const dogHealth = dog.health;
      for (let i = 0; i < 20; i++) step(state);
      expect(dog.health).toBeLessThan(dogHealth);
      // Ordered away, it holds its ground but keeps the order.
      soldier.order = { type: "move", destination: tileCenter(30, 24) };
      const at = { x: soldier.x, y: soldier.y };
      while (state.tick < soldier.pinnedUntil!) {
        step(state);
        expect({ x: soldier.x, y: soldier.y }).toEqual(at);
      }
      expect(soldier.order.type).toBe("move");
      dog.order = { type: "idle" };
      dog.weapon!.nextAttack = 1_000_000;
      for (let i = 0; i < 20; i++) step(state);
      expect(soldier.x).toBeLessThan(at.x);
    },
  );

  it("cannot pin the same soldier again until its immunity ends, whichever dog bites", () => {
    const { state, dog, soldier } = duel(0);
    dog.health = 10_000;
    soldier.weapon!.nextAttack = 1_000_000;
    const second = place(state, "attack-dog", 0, 36, 25);
    second.order = { type: "attack", targetId: soldier.id };
    second.health = 10_000;
    const bitten = untilPinned(state, soldier);
    const immuneUntil = soldier.pinImmuneUntil!;
    // Bites keep landing through the pin and the immunity, without a re-pin.
    const before = soldier.health;
    while (state.tick < immuneUntil - 1) {
      step(state);
      expect(soldier.pinImmuneUntil).toBe(immuneUntil);
      soldier.health = soldier.maxHealth;
    }
    expect(before).toBeLessThan(soldier.maxHealth);
    expect(soldier.pinnedUntil).toBe(bitten + DOG.pin!.ticks);
    // Once immunity ends, the next bite pins it again.
    // A soldier that keeps losing health would die first; keep it alive.
    const again = untilPinned(state, soldier);
    expect(again).toBeGreaterThanOrEqual(immuneUntil);
  });

  it("pins once when two dogs bite on the same tick", () => {
    const state = battlefield();
    const centre = tileCenter(36, 24);
    const soldier = spawnEntity(state, "soldier", 1, centre);
    soldier.order = { type: "idle" };
    soldier.weapon!.nextAttack = 1_000_000;
    // Both already within reach, on opposite sides, ready on the same tick.
    const dogs = [-300, 300].map((dx) => {
      const dog = spawnEntity(state, "attack-dog", 0, {
        x: centre.x + dx,
        y: centre.y,
      });
      dog.order = { type: "attack", targetId: soldier.id };
      return dog;
    });
    const bitten = untilPinned(state, soldier);
    expect(dogs[0]!.weapon!.nextAttack).toBe(dogs[1]!.weapon!.nextAttack);
    expect(soldier.health).toBe(soldier.maxHealth - 2 * DOG.weapon!.damage);
    expect(soldier.pinnedUntil).toBe(bitten + DOG.pin!.ticks);
    expect(soldier.pinImmuneUntil).toBe(
      bitten + DOG.pin!.ticks + DOG.pin!.immunityTicks,
    );
  });

  it("never pins vehicles, and cannot be ordered at them", () => {
    const state = battlefield();
    const tank = place(state, "tank", 1, 36, 24);
    tank.weapon!.nextAttack = 1_000_000;
    const dog = place(state, "attack-dog", 0, 37, 24);
    expect(
      submitCommand(state, {
        type: "attack",
        playerId: 0,
        tick: state.tick,
        entityIds: [dog.id],
        targetId: tank.id,
      }),
    ).toEqual({ ok: false, reason: "Attack Dogs can only bite infantry." });
    for (let i = 0; i < 200; i++) step(state);
    expect(tank.health).toBe(tank.maxHealth);
    expect(tank.pinnedUntil).toBeUndefined();
  });

  it("replays to the same state", () => {
    const run = () => {
      const { state } = duel(0);
      for (let i = 0; i < 300; i++) step(state);
      return hashState(state);
    };
    expect(run()).toBe(run());
  });
});

describe("a pin in a snapshot (#423)", () => {
  it("continues mid-pin exactly as if the match never stopped", () => {
    const { state, dog, soldier } = duel(1);
    dog.health = 10_000;
    untilPinned(state, soldier);
    for (let i = 0; i < 20; i++) step(state);
    const copy = restore(serialize(state));
    expect(hashState(copy)).toBe(hashState(state));
    for (let i = 0; i < 120; i++) {
      step(state);
      step(copy);
    }
    expect(hashState(copy)).toBe(hashState(state));
  });

  it("rejects pins no bite could have made", () => {
    const { state, dog, soldier } = duel(0);
    dog.health = 10_000;
    untilPinned(state, soldier);
    const text = serialize(state);
    const tamper = (change: (e: Record<string, unknown>) => void) => () => {
      const snapshot = JSON.parse(text);
      const target = snapshot.entities.find(
        (e: { id: number }) => e.id === soldier.id,
      );
      change(target);
      return restore(JSON.stringify(snapshot));
    };
    expect(tamper(() => {})).not.toThrow();
    const tick = state.tick;
    for (const change of [
      (e: Record<string, unknown>) => (e.pinnedUntil = tick + 61),
      (e: Record<string, unknown>) => (e.pinImmuneUntil = tick + 221),
      (e: Record<string, unknown>) => (e.pinnedUntil = -1),
      (e: Record<string, unknown>) => (e.pinnedUntil = 1.5),
      (e: Record<string, unknown>) => (e.pinnedUntil = "soon"),
      (e: Record<string, unknown>) => delete e.pinImmuneUntil,
      (e: Record<string, unknown>) =>
        (e.pinnedUntil = (e.pinImmuneUntil as number) + 1),
      (e: Record<string, unknown>) => (e.kind = "tank"),
    ])
      expect(tamper(change)).toThrow();
    // A pin on a dog itself: dogs are not infantry.
    const onDog = () => {
      const snapshot = JSON.parse(text);
      const d = snapshot.entities.find((e: { id: number }) => e.id === dog.id);
      d.pinnedUntil = tick;
      d.pinImmuneUntil = tick;
      return restore(JSON.stringify(snapshot));
    };
    expect(onDog).toThrow("Invalid pin in snapshot");
  });
});

describe("a pin ends when its unit leaves the field (#423)", () => {
  it.each([0, 1] as const)(
    "is released by boarding a Troop Transport, keeps its immunity, and the unloaded Sentinel walks (owner %i)",
    (owner) => {
      const state = battlefield();
      const soldier = place(state, "soldier", owner, 36, 24);
      // Right beside it, so the pinned Sentinel can board without a step.
      const jeep = spawnEntity(state, "troop-transport", owner, {
        x: soldier.x + 450,
        y: soldier.y,
      });
      jeep.order = { type: "idle" };
      const pin = DOG.pin!;
      soldier.pinnedUntil = state.tick + pin.ticks;
      soldier.pinImmuneUntil = state.tick + pin.ticks + pin.immunityTicks;
      const immuneUntil = soldier.pinImmuneUntil;
      const order = (command: Record<string, unknown>) =>
        submitCommand(state, {
          playerId: owner,
          tick: state.tick,
          ...command,
        } as never);
      expect(
        order({ type: "board", entityIds: [soldier.id], transportId: jeep.id }),
      ).toEqual({ ok: true });
      for (let i = 0; i < 5 && !jeep.passengers?.length; i++) step(state);
      expect(jeep.passengers?.map((p) => p.id)).toEqual([soldier.id]);
      expect(order({ type: "unload", entityIds: [jeep.id] })).toEqual({
        ok: true,
      });
      step(state);
      const out = state.entities.find((e) => e.id === soldier.id)!;
      expect(out).toBeDefined();
      // Well before the original pin would have ended.
      expect(state.tick).toBeLessThan(pin.ticks);
      expect((out.pinnedUntil ?? 0) > state.tick).toBe(false);
      expect(out.pinImmuneUntil).toBe(immuneUntil);
      const at = { x: out.x, y: out.y };
      out.order = { type: "move", destination: tileCenter(30, 24) };
      for (let i = 0; i < 10; i++) step(state);
      expect(out.x).toBeLessThan(at.x);
      // The fields still form a valid pair in a snapshot.
      expect(() => restore(serialize(state))).not.toThrow();
    },
  );

  it.each([0, 1] as const)(
    "is released by boarding the cable car (owner %i)",
    (owner) => {
      // The Alpine Spring cable car fixture, its stations at tiles (10, 7)
      // and (28, 8), with a lake between them.
      const state = createGame();
      state.entities = state.entities.filter((e) => e.kind === "headquarters");
      state.map.terrain.fill(0);
      // The terrain no longer has bridge tiles, so it has no bridge spans
      // either (#594); otherwise a snapshot of it is refused on restore.
      state.bridges = [];
      const stations = [tileCenter(10, 7), tileCenter(28, 8)] as const;
      state.map.cableCar = { stations: [...stations] };
      for (let y = 6; y <= 9; y++)
        for (let x = 11; x <= 27; x++)
          state.map.terrain[y * state.map.width + x] = 2;
      exploreAll(state);
      // A pinned Sentinel standing on the station's own platform tile.
      const rider = spawnEntity(state, "soldier", owner, stations[0]);
      rider.order = { type: "idle" };
      const pin = DOG.pin!;
      rider.pinnedUntil = state.tick + pin.ticks;
      rider.pinImmuneUntil = state.tick + pin.ticks + pin.immunityTicks;
      expect(
        submitCommand(state, {
          type: "board-cable-car",
          playerId: owner,
          tick: state.tick,
          station: 0,
          entityIds: [rider.id],
        }),
      ).toEqual({ ok: true });
      for (let i = 0; i < 10 && !state.cableCar?.journey; i++) step(state);
      const aboard = state.cableCar?.journey?.passengers.find(
        (p) => p.id === rider.id,
      );
      expect(aboard).toBeDefined();
      expect(state.tick).toBeLessThan(pin.ticks);
      expect(aboard!.pinnedUntil).toBeLessThanOrEqual(state.tick);
      expect(aboard!.pinImmuneUntil).toBe(pin.ticks + pin.immunityTicks);
    },
  );

  it.each([0, 1] as const)(
    "is released by entering a strongpoint, keeps its immunity, and the snapshot restores (owner %i)",
    (owner) => {
      const state = createGame(632);
      state.entities = state.entities.filter((e) => e.kind === "headquarters");
      state.map.terrain.fill(0);
      // The terrain no longer has bridge tiles, so it has no bridge spans
      // either (#594); otherwise a snapshot of it is refused on restore.
      state.bridges = [];
      state.map.elevation!.fill(0);
      exploreAll(state);
      const building = state.garrisons![0]!;
      // At the strongpoint's doorway, so the pinned Sentinel enters without a step.
      const soldier = spawnEntity(state, "soldier", owner, tileCenter(29, 5));
      soldier.order = { type: "idle" };
      const pin = DOG.pin!;
      soldier.pinnedUntil = state.tick + pin.ticks;
      soldier.pinImmuneUntil = state.tick + pin.ticks + pin.immunityTicks;
      const immuneUntil = soldier.pinImmuneUntil;
      expect(
        submitCommand(state, {
          type: "enter-garrison",
          playerId: owner,
          tick: state.tick,
          entityIds: [soldier.id],
          garrisonId: building.id,
        }),
      ).toEqual({ ok: true });
      step(state);
      expect(building.occupants.map((u) => u.id)).toEqual([soldier.id]);
      expect(state.tick).toBeLessThan(pin.ticks);
      expect(soldier.pinnedUntil).toBeLessThanOrEqual(state.tick);
      expect(soldier.pinImmuneUntil).toBe(immuneUntil);
      expect(() => restore(serialize(state))).not.toThrow();
    },
  );
});

describe("where a produced Attack Dog gathers (#423, #544)", () => {
  it.each([0, 1] as const)(
    "goes to the infantry rally point, and to the default once it is cleared (owner %i)",
    (owner) => {
      const { state, hq, infantry, vehicles } = match(owner);
      setRally(state, owner, infantry, "infantry");
      setRally(state, owner, vehicles, "vehicles");
      step(state);
      const first = produce(state, owner, "attack-dog");
      expect(near(destinationOf(first), infantry)).toBe(true);
      clearRally(state, owner, "infantry");
      step(state);
      const second = produce(state, owner, "attack-dog");
      expect(near(destinationOf(second), hq.rally)).toBe(true);
      // Its bite still pins infantry only: the rally rule leaves combat alone.
      expect(isInfantry("attack-dog")).toBe(false);
    },
  );
});
