import { describe, expect, it } from "vitest";
import {
  weaponEffect,
  weaponNote,
} from "../../apps/web/src/ui/damage-class-text";

// #146: the shown damage per shot is before armor (no per-target preview), so
// the selection panel and the Almanac say how each weapon class differs.
describe("weapon class text", () => {
  it("lists only the armor classes a weapon does not hit for full damage", () => {
    expect(weaponEffect("rifle")).toBe("50% vs heavy");
    expect(weaponEffect("cannon")).toBe("125% vs heavy");
  });

  it("states in the Almanac that damage per shot is before armor", () => {
    expect(weaponNote("rifle")).toBe(
      "Damage per shot is before armor: rifles deal 50% against heavy armor.",
    );
    expect(weaponNote("cannon")).toBe(
      "Damage per shot is before armor: cannons deal 125% against heavy armor.",
    );
  });
});
