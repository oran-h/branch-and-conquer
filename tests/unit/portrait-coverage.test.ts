import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  CONSTRUCTIBLE_KINDS,
  UNIT_KINDS,
} from "../../packages/content/src/index";
import { PORTRAIT_KINDS } from "../../apps/web/src/art/units3d/index";

describe("PBR portrait coverage", () => {
  it("covers current units and buildings apart from documented sprite fallbacks", () => {
    expect(new Set(PORTRAIT_KINDS).size).toBe(PORTRAIT_KINDS.length);
    const expected = ["headquarters", ...UNIT_KINDS, ...CONSTRUCTIBLE_KINDS];
    // New main content uses its battlefield sheets or procedural 2D art until
    // dedicated 24° hero assets are baked in a separate graphics change.
    const spriteFallbacks = new Set<string>([
      "pontoon-bridgelayer",
      "flame-trooper",
      "cryo-trooper",
      "repair-depot",
    ]);
    for (const kind of expected) {
      if (spriteFallbacks.has(kind)) continue;
      expect(PORTRAIT_KINDS).toContain(kind);
    }
  });

  it.each([0, 1])("has one baked 128px frame per kind for team %i", (team) => {
    const png = readFileSync(
      new URL(
        `../../apps/web/src/art/units3d/portraits-${team}.png`,
        import.meta.url,
      ),
    );
    expect(png.subarray(0, 8)).toEqual(
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    );
    expect(png.readUInt32BE(16)).toBe(PORTRAIT_KINDS.length * 128);
    expect(png.readUInt32BE(20)).toBe(128);
  });
});
