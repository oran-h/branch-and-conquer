import { describe, expect, it } from "vitest";
import {
  weaponEffect,
  weaponNote,
} from "../../apps/web/src/ui/damage-class-text";
import { almanacEntry } from "../../apps/web/src/ui/almanac-data";

// #146: the shown damage per shot is before armor (no per-target preview), so
// the selection panel and the Almanac say how each weapon class differs.
describe("weapon class text", () => {
  it("lists only the armor classes a weapon does not hit for full damage", () => {
    expect(weaponEffect("rifle")).toBe("50% vs heavy");
    expect(weaponEffect("cannon")).toBe("125% vs heavy");
  });
});

describe("explosive weapon class (#393)", () => {
  it("describes the Grenadier's grenades as explosives", () => {
    expect(weaponEffect("explosive")).toBe("50% vs heavy");
    expect(weaponNote("explosive")).toBe(
      "Damage per shot is before armor: explosives deal 50% against heavy armor.",
    );
    expect(almanacEntry("grenadier").details).toContainEqual({
      label: "Weapon",
      value: "Explosive",
    });
  });
});
