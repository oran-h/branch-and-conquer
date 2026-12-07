import { describe, expect, it } from "vitest";
import {
  DEFINITIONS,
  FRONT_ARC_DEGREES,
  REAR_ARC_DEGREES,
  tileCenter,
  validateDefinitions,
} from "@bac/content";
import type {
  Entity,
  EntityKind,
  GameState,
  PlayerId,
  UnitDefinition,
} from "@bac/shared";
import {
  armorArc,
  createGame,
  shotDamage,
  spawnEntity,
  step,
} from "@bac/simulation";
import { weaponDamage } from "../../simulation/src/research";
import { splashShot } from "../../simulation/src/systems/splash";

// Directional Tank armor (#633): stronger from the front, weaker from the
// rear, for direct shots only.

const withKind = (kind: EntityKind, change: Partial<UnitDefinition>) => ({
  ...DEFINITIONS,
  [kind]: { ...DEFINITIONS[kind], ...change },
});

describe("directional armor data (#633)", () => {
  it("gives the Tank a stronger front and a weaker rear, and no one else any", () => {
    expect(DEFINITIONS.tank.directionalArmor).toEqual({
      front: 75,
      side: 100,
      rear: 150,
    });
    const others = (Object.keys(DEFINITIONS) as EntityKind[]).filter(
      (kind) => kind !== "tank" && DEFINITIONS[kind].directionalArmor,
    );
    expect(others).toEqual([]);
    expect(FRONT_ARC_DEGREES + REAR_ARC_DEGREES).toBeLessThan(180);
  });

  it("rejects fractional or missing percentages, buildings, flyers and immobile units", () => {
    expect(() => validateDefinitions(DEFINITIONS)).not.toThrow();
    const armor = { front: 75, side: 100, rear: 150 };
    for (const [kind, change] of [
      ["tank", { directionalArmor: { ...armor, front: 0 } }],
      ["tank", { directionalArmor: { ...armor, rear: 1.5 } }],
      ["turret", { directionalArmor: armor }],
      ["aircraft", { directionalArmor: armor }],
      ["tank", { movement: undefined }],
    ] as [EntityKind, Partial<UnitDefinition>][])
      expect(
        () => validateDefinitions(withKind(kind, change)),
        `${kind} ${JSON.stringify(change)}`,
      ).toThrow(`Invalid ${kind}`);
  });
});

/** Only both headquarters on open, flat, explored ground. */
function field(): GameState {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  state.map.terrain.fill(0);
  state.map.elevation?.fill(0);
  state.explored[0].fill(1);
  state.explored[1].fill(1);
  return state;
}

/** A Tank of `owner` heading east, and an enemy `kind` at `degrees` from it. */
function tankAndShooter(
  owner: PlayerId,
  kind: "soldier" | "tank",
  degrees: number,
) {
  const state = field();
  const tank = spawnEntity(state, "tank", owner, tileCenter(30, 20));
  tank.hullFacing = 0;
  const angle = (degrees * Math.PI) / 180;
  const shooter = spawnEntity(state, kind, owner === 0 ? 1 : 0, {
    x: tank.x + Math.round(Math.cos(angle) * 2500),
    y: tank.y + Math.round(Math.sin(angle) * 2500),
  });
  return { state, tank, shooter };
}

describe("the arc a shot meets (#633)", () => {
  it("is the front within 60 degrees of the heading, the rear within 45 of behind, the sides otherwise", () => {
    for (const [degrees, arc] of [
      [0, "front"],
      [59, "front"],
      [-59, "front"],
      [61, "side"],
      [90, "side"],
      [-90, "side"],
      [134, "side"],
      [136, "rear"],
      [180, "rear"],
      [-136, "rear"],
    ] as const) {
      const { tank, shooter } = tankAndShooter(0, "soldier", degrees);
      expect(armorArc(tank, shooter), `${degrees}°`).toBe(arc);
    }
  });

  it("follows the chassis, not where the Tank aims", () => {
    const { tank, shooter } = tankAndShooter(0, "soldier", 180);
    tank.facing = Math.PI;
    expect(armorArc(tank, shooter)).toBe("rear");
    tank.hullFacing = Math.PI;
    expect(armorArc(tank, shooter)).toBe("front");
  });
});

describe("directional damage from a direct shot (#633)", () => {
  it.each([0, 1] as const)(
    "scales rifle and cannon shots by arc, rounded once (owner %i)",
    (owner) => {
      for (const [kind, expected] of [
        ["soldier", { front: 5, side: 7, rear: 10 }],
        ["tank", { front: 56, side: 75, rear: 113 }],
      ] as const)
        for (const [degrees, arc] of [
          [0, "front"],
          [90, "side"],
          [180, "rear"],
        ] as const) {
          const { state, tank, shooter } = tankAndShooter(owner, kind, degrees);
          expect(shotDamage(state, shooter, tank, true), `${kind} ${arc}`).toBe(
            expected[arc],
          );
          // Not a direct shot (a splash): the ordinary rule, whatever the arc.
          expect(shotDamage(state, shooter, tank)).toBe(expected.side);
        }
    },
  );

  it("adds research to the shot first, then scales it by arc once", () => {
    const { state, tank, shooter } = tankAndShooter(0, "soldier", 180);
    const raw = weaponDamage(state, shooter);
    state.players[1].upgrades["sentinel-weapons"] = 0;
    const upgraded = weaponDamage(state, shooter);
    expect(upgraded).toBeGreaterThan(raw);
    expect(shotDamage(state, shooter, tank, true)).toBe(
      Math.floor((upgraded * 50 * 150 + 5000) / 10000),
    );
  });

  it("leaves a Grenadier's burst and units without the armor unchanged", () => {
    const { state, tank, shooter } = tankAndShooter(0, "soldier", 180);
    const health = tank.health;
    const burstSplash = {
      radius: 1500,
      reach: "body" as const,
      primary: "included" as const,
      percent: 100,
    };
    splashShot(state, shooter, tank, burstSplash);
    const burst = health - tank.health;
    tank.health = health;
    tank.hullFacing = Math.PI;
    splashShot(state, shooter, tank, burstSplash);
    expect(health - tank.health).toBe(burst);
    const sentinel = spawnEntity(state, "soldier", 0, {
      x: shooter.x + 2000,
      y: shooter.y,
    });
    expect(shotDamage(state, shooter, sentinel, true)).toBe(
      shotDamage(state, shooter, sentinel),
    );
  });

  it.each([0, 1] as const)(
    "lets a squad behind a Tank hurt it more than the same squad in front (owner %i)",
    (owner) => {
      const loss = (degrees: number) => {
        const state = field();
        const tank = spawnEntity(state, "tank", owner, tileCenter(30, 20));
        tank.hullFacing = 0;
        tank.weapon!.nextAttack = 1_000_000;
        tank.order = { type: "hold-position" } as Entity["order"];
        const angle = (degrees * Math.PI) / 180;
        for (let i = 0; i < 3; i++) {
          const unit = spawnEntity(state, "soldier", owner === 0 ? 1 : 0, {
            x: tank.x + Math.round(Math.cos(angle) * 2600),
            y: tank.y + Math.round(Math.sin(angle) * 2600) + (i - 1) * 400,
          });
          unit.order = { type: "idle" };
        }
        for (let i = 0; i < 100; i++) step(state);
        return tank.maxHealth - tank.health;
      };
      const front = loss(0),
        rear = loss(180);
      expect(front).toBeGreaterThan(0);
      expect(rear).toBeGreaterThan(front);
      expect(rear / front).toBeGreaterThan(1.6);
    },
  );
});
