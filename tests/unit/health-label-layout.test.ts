import { expect, it } from "vitest";
import { placeHealthLabel } from "../../apps/web/src/rendering/health-label-layout";

const viewport = { left: 10, right: 310, top: 20, bottom: 190 };

it("centers the health bar and number above the unit", () => {
  expect(placeHealthLabel(75, 100, 50, 20, viewport, [])).toEqual({
    left: 50,
    right: 100,
    top: 80,
    bottom: 100,
  });
});

it("keeps edge labels inside the visible camera area", () => {
  expect(placeHealthLabel(310, 21, 50, 20, viewport, [])).toEqual({
    left: 260,
    right: 310,
    top: 20,
    bottom: 40,
  });
});

it("places a crowded formation without overlapping health labels", () => {
  const boxes: (typeof viewport)[] = [];
  for (let i = 0; i < 12; i++)
    placeHealthLabel(140, 120, 44, 14, viewport, boxes);
  for (const [index, a] of boxes.entries()) {
    for (const b of boxes.slice(index + 1))
      expect(
        a.right <= b.left ||
          b.right <= a.left ||
          a.bottom <= b.top ||
          b.bottom <= a.top,
      ).toBe(true);
    expect(a.top).toBeGreaterThanOrEqual(viewport.top);
    expect(a.bottom).toBeLessThanOrEqual(viewport.bottom);
  }
});
