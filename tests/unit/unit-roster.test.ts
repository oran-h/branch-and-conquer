import {
  ARMOR_LABELS,
  DEFINITIONS,
  UNIT_KINDS,
  WEAPON_LABELS,
  producerKindOf,
} from "../../packages/content/src";
import { describe, expect, it } from "vitest";
import {
  TIPS,
  productionBriefing,
  unitRoster,
  unitRosterHtml,
} from "../../apps/web/src/ui/unit-roster";

// #346: the Field manual and the main menu describe the trainable units from
// their definitions, so a new unit can never be missing from them.

describe("Field manual unit roster", () => {
  // The rendered Field manual and main menu are checked in the browser
  // (field-manual-search.spec.ts): they need the app's build info.
  it("lists every trainable unit exactly once in the manual's entries", () => {
    const html = unitRosterHtml();
    for (const kind of UNIT_KINDS) {
      const entry = `<dt data-unit="${kind}">`;
      expect(html.split(entry).length - 1, kind).toBe(1);
    }
    expect(
      unitRoster()
        .map((e) => e.kind)
        .sort(),
    ).toEqual([...UNIT_KINDS].sort());
  });

  it("states each unit's armor and cost from its definition", () => {
    for (const { kind, text } of unitRoster()) {
      const def = DEFINITIONS[kind];
      expect(text, kind).toContain(`${ARMOR_LABELS[def.armor]} armor`);
      expect(text, kind).toContain(`◆ ${def.cost}`);
    }
  });

  it("names each unit's own weapon class and where it is trained", () => {
    for (const { kind, text } of unitRoster()) {
      const def = DEFINITIONS[kind];
      if (def.weapon) expect(text, kind).toContain(WEAPON_LABELS[def.weapon]);
      expect(text, kind).toContain(
        producerKindOf(kind) === "port"
          ? "at a Port."
          : "at your headquarters.",
      );
    }
    // Fixed anchors, so a roster that labels every unit the same way or
    // always names the headquarters cannot pass by accident.
    const text = (kind: string) =>
      unitRoster().find((e) => e.kind === kind)!.text;
    expect(text("grenadier")).toContain("Explosive");
    expect(text("tank")).toContain("Cannon");
    expect(text("soldier")).toContain("Rifle");
    expect(text("gunboat")).toContain("at a Port.");
    expect(text("gunboat")).not.toContain("at your headquarters");
  });

  it("keeps the hand-written tips and shows each with its unit", () => {
    // The tips explain behavior the numbers cannot, such as the RPG
    // soldier ignoring infantry, so losing one should be a deliberate choice.
    expect(Object.keys(TIPS).sort()).toEqual([
      "artillery",
      "grenadier",
      "heavy-harvester",
      "rpg-soldier",
      "shielded-sentinel",
      "tank",
    ]);
    const roster = unitRoster();
    for (const [kind, tip] of Object.entries(TIPS)) {
      expect(tip, kind).toBeTruthy();
      const entry = roster.find((e) => e.kind === kind);
      expect(entry, kind).toBeDefined();
      expect(entry!.text, kind).toContain(tip);
    }
  });

  it("no longer calls the light-armored Shielded Sentinel heavy (#385)", () => {
    const sentinel = unitRoster().find((e) => e.kind === "shielded-sentinel")!;
    expect(DEFINITIONS["shielded-sentinel"].armor).toBe("light");
    expect(DEFINITIONS["shielded-sentinel"].description).not.toMatch(/heavy/i);
    expect(sentinel.text).not.toMatch(/heavy/i);
    expect(sentinel.text).toContain("Light armor");
  });

  it("covers units the old hand-written manual left out", () => {
    const names = unitRoster().map((e) => e.name);
    for (const kind of ["medic", "anti-tank-drone", "aircraft"] as const)
      expect(names).toContain(DEFINITIONS[kind].name);
  });

  it("names the drone's impact instead of calling it unarmed", () => {
    const drone = unitRoster().find((e) => e.kind === "anti-tank-drone")!;
    expect(drone.text).toContain("Single-use impact");
    const harvester = unitRoster().find((e) => e.kind === "harvester")!;
    expect(harvester.text).toContain("Unarmed");
  });
});

describe("main menu briefing", () => {
  it("counts the units trained at the headquarters instead of naming two", () => {
    const atHeadquarters = UNIT_KINDS.filter(
      (kind) =>
        (DEFINITIONS[kind].producer ?? "headquarters") === "headquarters",
    ).length;
    expect(productionBriefing()).toBe(
      `Produce Sentinels, Tanks and ${atHeadquarters - 2} more unit types at your headquarters.`,
    );
  });
});
