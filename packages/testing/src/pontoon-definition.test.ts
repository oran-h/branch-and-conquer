import { describe, expect, it } from "vitest";
import {
  DEFINITIONS,
  MAX_ACTIVE_PONTOONS_PER_PLAYER,
  MAX_PONTOON_SPAN_TILES,
  PONTOON_BUILD_TICKS,
  PONTOON_COST,
  PONTOON_HEALTH,
  PONTOON_WORK_RANGE,
  UNIT_KINDS,
  canAttack,
  canMove,
  domainOf,
  producerKindOf,
  targetClass,
  validateDefinitions,
} from "@bac/content";

describe("Pontoon Bridgelayer definition and rules (#684)", () => {
  it("registers pontoon-bridgelayer as an unarmed ground engineering vehicle", () => {
    const def = DEFINITIONS["pontoon-bridgelayer"];
    expect(def).toBeDefined();
    expect(def.category).toBe("unit");
    expect(def.behavior).toBe("bridge");
    expect(def.health).toBe(240);
    expect(def.cost).toBe(160);
    expect(def.buildTicks).toBe(140);
    expect(def.movement?.speed).toBe(65);
    expect(def.armor).toBe("heavy");
    expect(def.weapon).toBeUndefined();

    expect(UNIT_KINDS).toContain("pontoon-bridgelayer");
    expect(canMove("pontoon-bridgelayer")).toBe(true);
    expect(canAttack("pontoon-bridgelayer")).toBe(false);
    expect(domainOf("pontoon-bridgelayer")).toBe("ground");
    expect(producerKindOf("pontoon-bridgelayer")).toBe("headquarters");
    expect(targetClass("pontoon-bridgelayer")).toBe("vehicle");
    expect(() => validateDefinitions(DEFINITIONS)).not.toThrow();
  });

  it("exposes centralized pontoon balance constants", () => {
    expect(PONTOON_COST).toBe(80);
    expect(PONTOON_BUILD_TICKS).toBe(100);
    expect(PONTOON_HEALTH).toBe(350);
    expect(MAX_PONTOON_SPAN_TILES).toBe(5);
    expect(MAX_ACTIVE_PONTOONS_PER_PLAYER).toBe(2);
    expect(PONTOON_WORK_RANGE).toBeGreaterThan(1000);
  });
});
