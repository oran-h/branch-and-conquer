import { describe, expect, it } from "vitest";
import {
  weaponEffect,
  weaponNote,
} from "../../apps/web/src/ui/damage-class-text";
import { almanacEntry, armorNote } from "../../apps/web/src/ui/almanac-data";
import { ARMOR_CLASSES, DAMAGE_PERCENT } from "../../packages/content/src";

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

  it("lists three weapon classes as a sentence, not a chain of 'and'", () => {
    expect(armorNote("heavy")).toBe(
      "Rifles deal 50%, cannons deal 125% and explosives deal 50% of their damage against heavy armor.",
    );
    expect(armorNote("heavy", "cannon")).toBe(
      "Rifles deal 50% and explosives deal 50% of their damage against heavy armor.",
    );
  });

  it("keeps the Grenadier's damage equal to a rifle's against every armor", () => {
    for (const armor of ARMOR_CLASSES)
      expect(DAMAGE_PERCENT.explosive[armor]).toBe(DAMAGE_PERCENT.rifle[armor]);
  });
});
