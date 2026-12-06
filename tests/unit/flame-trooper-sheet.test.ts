import { describe, expect, it } from "vitest";
import {
  DIRECTIONS,
  entitySheet,
  sheetFrame,
  sheetMuzzle,
} from "../../apps/web/src/art/units3d";

describe("Flame Trooper sheet (#749)", () => {
  it("is a standing, directional sheet like the other infantry", () => {
    const sheet = entitySheet("flame-trooper");
    expect(sheet?.directional).toBe(true);
    expect(sheet?.standing).toBe(true);
    // Facing north and south picks different upright frames instead of
    // rotating one flat figure.
    expect(sheetFrame("flame-trooper", -Math.PI / 2)).not.toBe(
      sheetFrame("flame-trooper", Math.PI / 2),
    );
  });

  it("records a nozzle for every baked direction", () => {
    expect(entitySheet("flame-trooper")?.muzzles).toHaveLength(DIRECTIONS);
  });

  it("starts the flame at the drawn nozzle, out in the direction of fire", () => {
    for (let i = 0; i < DIRECTIONS; i++) {
      const angle = (i / DIRECTIONS) * Math.PI * 2;
      const tip = sheetMuzzle("flame-trooper", angle)!;
      // The three-quarter view foreshortens the wand most when it faces the
      // viewer, so the nozzle sits closest to the feet there.
      expect(Math.hypot(tip.x, tip.y)).toBeGreaterThan(5);
      expect(tip.x * Math.cos(angle) + tip.y * Math.sin(angle)).toBeGreaterThan(
        0,
      );
    }
  });
});
