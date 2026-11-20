import { describe, expect, it } from "vitest";
import { zoomAnchorCenter } from "../../apps/web/src/camera/zoom-anchor";

describe("cursor-centered zoom", () => {
  it.each([
    [-450, -250],
    [450, -250],
    [-450, 250],
    [450, 250],
    [0, -250],
    [450, 0],
    [0, 250],
    [-450, 0],
  ])("keeps the world point at offset (%s, %s) for zoom in and out", (x, y) => {
    const center = { x: 800, y: 560 };
    const offset = { x, y };
    for (const [before, after] of [
      [1, 1.1],
      [1.6, 1.44],
      [0.42, 0.7],
    ] as const) {
      const next = zoomAnchorCenter(center, offset, before, after);
      expect(next.x + x / after).toBeCloseTo(center.x + x / before, 10);
      expect(next.y + y / after).toBeCloseTo(center.y + y / before, 10);
    }
  });

  it("does not drift at a zoom limit or when zooming at the viewport center", () => {
    const center = { x: 800, y: 560 };
    expect(zoomAnchorCenter(center, { x: 430, y: -200 }, 1.6, 1.6)).toEqual(
      center,
    );
    expect(zoomAnchorCenter(center, { x: 0, y: 0 }, 0.7, 1.6)).toEqual(center);
  });

  it("is reversible across consecutive events without a render between them", () => {
    const center = { x: 800, y: 560 };
    const offset = { x: -390, y: 215 };
    let next = center;
    let previous = 1;
    for (const zoom of [1.1, 1.21, 1.331, 1]) {
      next = zoomAnchorCenter(next, offset, previous, zoom);
      previous = zoom;
    }
    expect(next.x).toBeCloseTo(center.x, 10);
    expect(next.y).toBeCloseTo(center.y, 10);
  });
});
