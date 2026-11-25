import { describe, expect, it } from "vitest";
import { DEFINITIONS, tileCenter } from "@bac/content";
import type { Entity } from "@bac/shared";
import { createGame, spawnEntity, step } from "@bac/simulation";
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
    // The same line for a ship and the Port, at their real health (#364).
    for (const kind of ["gunboat", "port"] as const) {
      const max = DEFINITIONS[kind].health;
      expect(showsDamage(at(kind, Math.floor(max / 3), max)), kind).toBe(true);
      expect(showsDamage(at(kind, Math.floor(max / 3) + 1, max)), kind).toBe(
        false,
      );
    }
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
      // A nearly sunk ship and a battered Port look damaged too (#364).
      "gunboat",
      "port",
    ] as const)
      expect(showsDamage(at(kind, 10)), kind).toBe(true);
    for (const kind of ["soldier", "shielded-sentinel", "medic"] as const)
      expect(showsDamage(at(kind, 10)), kind).toBe(false);
  });

  it("are not shown on a construction site or a destroyed entity", () => {
    expect(showsDamage({ ...at("turret", 10), construction: 50 })).toBe(false);
    // A Port being built on the bank, however low its health (#364).
    expect(showsDamage({ ...at("port", 10), construction: 50 })).toBe(false);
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

  it("counts burning Gunboats and Ports in the same budget (#364)", () => {
    const tanks = Array.from({ length: FULL_FIRE_LIMIT }, (_, i) =>
      burning(i + 1, 1000, 90),
    );
    const boat = { ...burning(40, 1000, 10), kind: "gunboat" as const };
    const port = { ...burning(41, 1000, 10), kind: "port" as const };
    const chosen = fullFires([...tanks, boat, port], view);
    expect(chosen.size).toBe(FULL_FIRE_LIMIT);
    // The two most damaged burn first.
    expect(chosen.has(boat.id)).toBe(true);
    expect(chosen.has(port.id)).toBe(true);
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

describe("a damaged Gunboat recovers its look (#364)", () => {
  it("stops burning once a Medic on the bank heals it above a third", () => {
    // Ships cannot be repaired, but a Medic heals any wounded unit near it,
    // ships included.
    const s = createGame(1);
    s.entities = s.entities.filter((e) => e.kind === "headquarters");
    const { width, height, terrain } = s.map;
    let spot: { x: number; y: number } | undefined;
    for (let y = 1; y < height - 1 && !spot; y++)
      for (let x = 0; x < width && !spot; x++)
        if (terrain[y * width + x] === 2 && terrain[(y + 1) * width + x] === 0)
          spot = { x, y };
    const boat = spawnEntity(s, "gunboat", 0, tileCenter(spot!.x, spot!.y));
    boat.order = { type: "idle" };
    boat.health = Math.floor(boat.maxHealth / 4);
    const medic = spawnEntity(s, "medic", 0, tileCenter(spot!.x, spot!.y + 1));
    medic.order = { type: "idle" };
    expect(showsDamage(boat)).toBe(true);
    for (let t = 0; t < 600 && showsDamage(boat); t++) step(s);
    expect(showsDamage(boat)).toBe(false);
    expect(boat.health * 3).toBeGreaterThan(boat.maxHealth);
  });
});
