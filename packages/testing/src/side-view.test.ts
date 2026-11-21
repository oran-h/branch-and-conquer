import { describe, expect, it } from "vitest";
import { PRESENTATION } from "../../../apps/web/src/art/presentation";
import {
  SIDE_VIEW_DEAD_ZONE,
  facesWest,
} from "../../../apps/web/src/rendering/orientation";

// Facing 0 is east, and angles grow clockwise on screen (south is π/2).
describe("side-view sprite mirroring", () => {
  it("mirrors toward west and back to east, whatever it showed before", () => {
    for (const previous of [false, true]) {
      expect(facesWest(0, previous)).toBe(false);
      expect(facesWest(Math.PI / 4, previous)).toBe(false);
      expect(facesWest(-Math.PI / 4, previous)).toBe(false);
      expect(facesWest(Math.PI, previous)).toBe(true);
      expect(facesWest(-Math.PI, previous)).toBe(true);
      expect(facesWest((3 * Math.PI) / 4, previous)).toBe(true);
      expect(facesWest((-3 * Math.PI) / 4, previous)).toBe(true);
    }
  });

  it("keeps its side while heading close to due north or south", () => {
    const edge = Math.acos(SIDE_VIEW_DEAD_ZONE);
    for (const facing of [
      Math.PI / 2,
      -Math.PI / 2,
      // Just inside the dead zone, on both sides of north and south.
      edge + 0.01,
      Math.PI - edge - 0.01,
      -edge - 0.01,
      -(Math.PI - edge - 0.01),
    ])
      for (const previous of [false, true])
        expect(facesWest(facing, previous), String(facing)).toBe(previous);
  });

  it("picks a side again just outside the dead zone", () => {
    const edge = Math.acos(SIDE_VIEW_DEAD_ZONE);
    expect(facesWest(edge - 0.01, true)).toBe(false);
    expect(facesWest(Math.PI - edge + 0.01, false)).toBe(true);
  });

  it("applies to the side-view artwork of the Artillery and the Gunboat, and the standing Grenadier figure", () => {
    const sideViews = Object.entries(PRESENTATION)
      .filter(([, presentation]) => presentation.sideView)
      .map(([kind]) => kind)
      .sort();
    // The Grenadier has no directional sheet: rotating its upright drawing
    // made it look like it was lying down when it faced up, down or left.
    expect(sideViews).toEqual(["artillery", "grenadier", "gunboat"]);
  });
});
