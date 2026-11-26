import { describe, expect, it } from "vitest";
import {
  DIRECTIONS,
  entitySheet,
  sheetMuzzle,
} from "../../apps/web/src/art/units3d";

describe("Machine Gunner muzzle (#253)", () => {
  it("records a muzzle for every baked direction", () => {
    expect(entitySheet("machine-gunner")?.muzzles).toHaveLength(DIRECTIONS);
  });

  it("starts a shot at the drawn barrel, out in the direction of fire", () => {
    for (let i = 0; i < DIRECTIONS; i++) {
      const angle = (i / DIRECTIONS) * Math.PI * 2;
      const tip = sheetMuzzle("machine-gunner", angle)!;
      // The barrel reaches away from the feet, towards the target (the
      // three-quarter view foreshortens it most when it faces the viewer).
      expect(Math.hypot(tip.x, tip.y)).toBeGreaterThan(10);
      expect(tip.x * Math.cos(angle) + tip.y * Math.sin(angle)).toBeGreaterThan(
        0,
      );
    }
  });

  it("leaves other kinds' shots where they were", () => {
    expect(sheetMuzzle("soldier", 0)).toBeNull();
    expect(sheetMuzzle("tank", 0)).toBeNull();
  });
});
