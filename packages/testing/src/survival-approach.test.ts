import { describe, expect, it } from "vitest";
import { TICKS_PER_SECOND } from "@bac/shared";
import {
  BATTLEFIELDS,
  SURVIVAL_APPROACH_TICKS,
  survivalApproach,
  survivalOriginTile,
  survivalTargetTile,
} from "@bac/content";

// #811: the approach cue is computed from the map layout alone, like
// survivalTargetTile, so it can leak nothing about the live wave.

describe("survival wave approach (#811)", () => {
  it("shows for the last 30 seconds of a countdown", () => {
    expect(SURVIVAL_APPROACH_TICKS).toBe(30 * TICKS_PER_SECOND);
  });

  it("reads both tiles from the battlefield table", () => {
    expect(survivalTargetTile("verdant-divide")).toEqual({
      tileX: 8,
      tileY: 37,
    });
    expect(survivalOriginTile("verdant-divide")).toEqual({
      tileX: 63,
      tileY: 10,
    });
    expect(survivalOriginTile(undefined)).toEqual(
      survivalOriginTile("verdant-divide"),
    );
  });

  it("names the broad compass sector the waves set out from", () => {
    // Verdant Divide: red sits 55 tiles east and 27 north of blue.
    expect(survivalApproach("verdant-divide")).toBe("north-east");
    // Copper Spring: almost due east (29 tiles east, 1 south).
    expect(survivalApproach("copper-spring")).toBe("east");
  });

  it("is defined for every battlefield", () => {
    for (const id of Object.keys(BATTLEFIELDS))
      expect(typeof survivalApproach(id as keyof typeof BATTLEFIELDS)).toBe(
        "string",
      );
  });
});
