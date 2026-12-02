import { beforeAll, describe, expect, it } from "vitest";
import {
  FOREST_SPEED_PERCENT,
  MUD_SPEED_PERCENT,
  terrainLabel,
  terrainSpeedPercent,
} from "../../packages/content/src";
import {
  TERRAIN_MUD,
  TERRAIN_OPEN,
  TERRAIN_SPARSE_FOREST,
} from "../../packages/shared/src";

// #896: the forest and mud slowdowns players read in the selection panel and
// the Field manual come from the speed constants the movement code uses.

let entry = "";

beforeAll(async () => {
  // The manual shows the build label, which Vite defines for the app.
  (globalThis as { __BUILD_INFO__?: unknown }).__BUILD_INFO__ = {
    version: "test",
    revision: "0000000",
  };
  const { helpDialog } = await import("../../apps/web/src/ui/help-dialog");
  entry =
    /<dt>Lakes, forests, and mud<\/dt><dd>(.*?)<\/dd>/.exec(
      helpDialog(),
    )?.[1] ?? "";
});

describe("terrain slowdown texts (#896)", () => {
  it("label each slow tile with the slowdown the movement code applies", () => {
    for (const [tile, name] of [
      [TERRAIN_SPARSE_FOREST, "sparse forest"],
      [TERRAIN_MUD, "mud"],
    ] as const)
      expect(terrainLabel(tile)).toBe(
        `In ${name} (−${100 - terrainSpeedPercent(tile)}% speed)`,
      );
    expect(terrainLabel(TERRAIN_OPEN)).toBeNull();
    expect(terrainSpeedPercent(TERRAIN_SPARSE_FOREST)).toBe(
      FOREST_SPEED_PERCENT,
    );
    expect(terrainSpeedPercent(TERRAIN_MUD)).toBe(MUD_SPEED_PERCENT);
  });

  it("states both slowdowns in the Field manual from the constants", () => {
    expect(entry).not.toBe("");
    expect(entry).toContain(
      `Sparse forests slow ground movement by ${100 - FOREST_SPEED_PERCENT}% and mud slows it by ${100 - MUD_SPEED_PERCENT}%.`,
    );
  });

  it("keeps today's wording for today's values", () => {
    // Anchors, so a broken template cannot pass.
    expect(terrainLabel(TERRAIN_SPARSE_FOREST)).toBe(
      "In sparse forest (−30% speed)",
    );
    expect(terrainLabel(TERRAIN_MUD)).toBe("In mud (−45% speed)");
    expect(entry).toContain("by 30% and mud slows it by 45%");
  });
});
