import { describe, expect, it } from "vitest";
import {
  DEFINITIONS,
  UNIT_KINDS,
  canMove,
  hasWeapon,
  isInfantry,
  validateDefinitions,
} from "@bac/content";
import type { Entity, EntityKind, UnitDefinition } from "@bac/shared";
import { spawnEntity, step, validateCommand } from "@bac/simulation";
import { buildingOn } from "./building-capture-helpers";
import { OWNERS, capture, field, hqOf, other } from "./engineer-helpers";

// The Engineer (#142): a cheap, slow, fragile unarmed foot soldier that
// captures an enemy building below half health.

const ENGINEER = DEFINITIONS.engineer;

const withKind = (kind: EntityKind, change: Partial<UnitDefinition>) => ({
  ...DEFINITIONS,
  [kind]: { ...DEFINITIONS[kind], ...change },
});

describe("the Engineer's definition (#142)", () => {
  it("is a cheap, slow, fragile, unarmed foot soldier trained at the headquarters", () => {
    expect(UNIT_KINDS).toContain("engineer");
    expect(ENGINEER.category).toBe("unit");
    expect(ENGINEER.behavior).toBe("capture");
    expect(hasWeapon("engineer")).toBe(false);
    expect(canMove("engineer")).toBe(true);
    expect(isInfantry("engineer")).toBe(true);
    expect(ENGINEER.producer ?? "headquarters").toBe("headquarters");
    const sentinel = DEFINITIONS.soldier;
    expect(ENGINEER.cost).toBeLessThan(DEFINITIONS.tank.cost);
    expect(ENGINEER.health).toBeLessThan(sentinel.health);
    expect(ENGINEER.movement!.speed).toBeLessThan(sentinel.movement!.speed);
  });

  it("rejects a capturing unit that is armed, a building, airborne or immobile", () => {
    expect(() => validateDefinitions(DEFINITIONS)).not.toThrow();
    for (const change of [
      { weapon: { class: "rifle", damage: 5, range: 1000, cooldown: 20 } },
      { category: "building" },
      { layer: "air" },
      { movement: undefined },
    ] as Partial<UnitDefinition>[])
      expect(
        () => validateDefinitions(withKind("engineer", change)),
        JSON.stringify(change),
      ).toThrow("Invalid engineer");
  });
});

describe("the capture command (#142)", () => {
  it.each(OWNERS)(
    "sends only the Engineers in a selection to an enemy building it can see (owner %i)",
    (owner) => {
      const { state, turret, engineers } = field(owner, 2);
      const sentinel = spawnEntity(state, "soldier", owner, {
        x: engineers[0]!.x,
        y: engineers[0]!.y + 1500,
      });
      sentinel.order = { type: "idle" };
      expect(capture(state, owner, [...engineers, sentinel], turret)).toEqual({
        ok: true,
      });
      step(state);
      for (const engineer of engineers)
        expect(engineer.order).toEqual({
          type: "capture",
          buildingId: turret.id,
        });
      expect(sentinel.order.type).toBe("idle");
    },
  );

  it.each(OWNERS)(
    "refuses without Engineers, for its own building, the headquarters, a building site or one it cannot see (owner %i)",
    (owner) => {
      const { state, turret, engineers, tile } = field(owner);
      const sentinel = spawnEntity(state, "soldier", owner, {
        x: engineers[0]!.x,
        y: engineers[0]!.y + 1500,
      });
      const accepted = (units: Entity[], building: Entity) =>
        validateCommand(state, {
          type: "capture",
          playerId: owner,
          tick: state.tick,
          entityIds: units.map((u) => u.id),
          buildingId: building.id,
        }).ok;
      expect(accepted([sentinel], turret)).toBe(false);
      const own = buildingOn(state, "turret", owner, {
        x: tile.x,
        y: tile.y + 3,
      });
      expect(accepted(engineers, own)).toBe(false);
      expect(accepted(engineers, hqOf(state, other(owner)))).toBe(false);
      turret.construction = 10;
      expect(accepted(engineers, turret)).toBe(false);
      turret.construction = 0;
      expect(accepted(engineers, turret)).toBe(true);
      state.explored[owner].fill(0);
      expect(accepted(engineers, turret)).toBe(false);
    },
  );

  it("refuses another player's Engineers", () => {
    const { state, turret, engineers } = field(0);
    expect(
      validateCommand(state, {
        type: "capture",
        playerId: 1,
        tick: state.tick,
        entityIds: engineers.map((u) => u.id),
        buildingId: turret.id,
      }).ok,
    ).toBe(false);
  });
});
