import { describe, expect, it } from "vitest";
import type { Entity } from "@bac/shared";
import {
  FULL_FIRE_LIMIT,
  fullFires,
  showsDamage,
} from "../../../apps/web/src/rendering/damage";

const at = (kind: Entity["kind"], health: number, maxHealth = 300) => ({
  kind,
  health,
  maxHealth,
  construction: 0,
});

describe("battle damage marks", () => {
  it("appear at one third of maximum health or less, not above", () => {
    expect(showsDamage(at("tank", 101))).toBe(false);
    expect(showsDamage(at("tank", 100))).toBe(true);
    expect(showsDamage(at("tank", 1))).toBe(true);
    // A maximum that does not divide by three: 100 of 301 is below a third.
    expect(showsDamage(at("tank", 100, 301))).toBe(true);
    expect(showsDamage(at("tank", 101, 301))).toBe(false);
  });

  it("are shown for vehicles and buildings, not infantry", () => {
    for (const kind of [
      "headquarters",
      "tank",
      "artillery",
      "turret",
      "sniper-tower",
      "harvester",
      // The Attack Helicopter burns on its lifted body (#328).
      "aircraft",
    ] as const)
      expect(showsDamage(at(kind, 10)), kind).toBe(true);
    for (const kind of ["soldier", "shielded-sentinel", "medic"] as const)
      expect(showsDamage(at(kind, 10)), kind).toBe(false);
  });

  it("are not shown on a construction site or a destroyed entity", () => {
    expect(showsDamage({ ...at("turret", 10), construction: 50 })).toBe(false);
    expect(showsDamage(at("turret", 0))).toBe(false);
  });

  it("go away when the health returns above one third", () => {
    const building = at("turret", 50);
    expect(showsDamage(building)).toBe(true);
    building.health = 150;
    expect(showsDamage(building)).toBe(false);
  });
});

describe("the full fire", () => {
  const burning = (id: number, x: number, health = 50) => ({
    id,
    kind: "tank" as const,
    health,
    maxHealth: 300,
    construction: 0,
    x,
    y: 1000,
  });
  const view = { x: 0, y: 0, width: 10000, height: 10000 };

  it(`is drawn for at most ${FULL_FIRE_LIMIT} entities, in view first`, () => {
    const inView = Array.from({ length: 6 }, (_, i) => burning(i + 1, 1000)),
      outside = Array.from({ length: 6 }, (_, i) => burning(i + 20, 50000, 10));
    const chosen = fullFires([...outside, ...inView], view);
    expect(chosen.size).toBe(FULL_FIRE_LIMIT);
    for (const e of inView) expect(chosen.has(e.id)).toBe(true);
  });

  it("goes to the most damaged, then the oldest, and skips healthy entities", () => {
    const entities = [
      burning(5, 1000, 90),
      burning(3, 1000, 20),
      burning(4, 1000, 20),
      burning(1, 1000, 300),
    ];
    expect([...fullFires(entities, view, 2)]).toEqual([3, 4]);
    expect(fullFires(entities, view).has(1)).toBe(false);
  });
});
