import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error Plain JS sprite-baker registry has no .d.ts
import { SHEETS } from "../../tools/sprite-baker/sheets.js";
// @ts-expect-error Plain ESM sprite-baker selection helper has no .d.ts
import * as selection from "../../tools/sprite-baker/selection.mjs";

const ownedSheets = selection.PBR_OWNED_SHEETS as ReadonlySet<string>;
const selectSheets = selection.selectLegacySheets as (
  only?: string,
) => [string, unknown][];

describe("sprite-baker PBR/legacy output ownership", () => {
  it("excludes all PBR-owned core and roster sheets from default legacy selection and check", () => {
    const selected = selectSheets(undefined).map(([name]) => name);
    expect(selected.length).toBeGreaterThan(0);
    for (const pbrSheet of ownedSheets) {
      expect(selected).not.toContain(pbrSheet);
    }
    // Every migrated PBR roster sheet must be protected from legacy overwrite.
    for (const migrated of [
      "soldier",
      "medic",
      "rpg-soldier",
      "grenadier",
      "machine-gunner",
      "flame-trooper",
      "shielded-sentinel",
      "heavy-harvester",
      "bulldozer",
      "attack-helicopter",
      "anti-tank-drone",
      "drone",
      "gunboat",
      "turret",
      "sniper-tower",
      "port",
      "tank",
      "harvester",
      "headquarters",
    ]) {
      expect(ownedSheets.has(migrated)).toBe(true);
      expect(selected).not.toContain(migrated);
    }
    // Genuinely remaining legacy outputs stay active in the legacy baker.
    // The UAV (#589), the Troop Transport (#392), the Attack Dog (#423), the
    // Crystal Extractor (#350), the Observation Tower (#351) and the
    // Engineer (#142) are baked here too, like the recon drone.
    expect(selected.sort()).toEqual([
      "attack-dog",
      "crystal-extractor",
      "engineer",
      "moss-rocks",
      "observation-tower",
      "recon",
      "terrain",
      "troop-transport",
      "uav",
    ]);
  });

  it("does not register conflicting legacy pines or granite-rocks sheets", () => {
    expect(Object.hasOwn(SHEETS, "pines")).toBe(false);
    expect(Object.hasOwn(SHEETS, "granite-rocks")).toBe(false);
  });

  it("explicitly rejects --only for any PBR-owned sheet", () => {
    for (const pbrSheet of ownedSheets) {
      expect(() => selectSheets(pbrSheet)).toThrow(/tools\/render-studio/);
    }
  });

  it("allows --only for remaining legacy sheets and rejects unknown names", () => {
    for (const legacy of ["recon", "moss-rocks", "terrain", "uav"]) {
      const picked = selectSheets(legacy);
      expect(picked).toHaveLength(1);
      expect(picked[0]?.[0]).toBe(legacy);
    }
    expect(() => selectSheets("nonexistent-sheet")).toThrow(/Unknown legacy/);
  });

  it("keeps Sentinel owned exclusively by bake-roster.js (not legacy bake-units.js)", () => {
    const unitsSource = readFileSync(
      path.resolve("tools/render-studio/bake-units.js"),
      "utf8",
    );
    expect(unitsSource).not.toMatch(/results\[`soldier-/);
    expect(unitsSource).not.toContain("buildPbrSentinel");
  });
});
