import { describe, expect, it } from "vitest";
import { minimapFraction } from "../../apps/web/src/ui/minimap-pointer";

// #331: the minimap is drawn inside a 1px CSS border, so a click is measured
// from the content box, not the bounding rectangle that includes the border.

/**
 * A minimap at (100, 50) whose drawing is `width` × `height` inside a
 * `border`px border, as the browser reports it: the bounding rectangle and
 * the computed border widths keep fractions. Unstyled (no computed border,
 * as before layout), the style values are empty.
 */
function canvas(border: number, styled = true, width = 180, height = 160) {
  const px = styled ? `${border}px` : "";
  return {
    box: {
      getBoundingClientRect: () => ({
        left: 100,
        top: 50,
        width: width + 2 * border,
        height: height + 2 * border,
      }),
    },
    style: {
      borderLeftWidth: px,
      borderTopWidth: px,
      borderRightWidth: px,
      borderBottomWidth: px,
      paddingLeft: styled ? "0px" : "",
      paddingTop: styled ? "0px" : "",
      paddingRight: styled ? "0px" : "",
      paddingBottom: styled ? "0px" : "",
    },
  };
}

const at = (c: ReturnType<typeof canvas>, x: number, y: number) =>
  minimapFraction(c.box, c.style, x, y);

describe("minimap pointer position", () => {
  it("maps the content box's corners and centre to 0, 1 and one half", () => {
    const box = canvas(1);
    expect(at(box, 101, 51)).toEqual({ x: 0, y: 0 });
    expect(at(box, 281, 211)).toEqual({ x: 1, y: 1 });
    expect(at(box, 191, 131)).toEqual({ x: 0.5, y: 0.5 });
  });

  it("puts a click at a tile's centre on that tile, even beside the far edge", () => {
    // 64×40 tiles drawn over 180×160 pixels, as on a scaled-down minimap.
    const box = canvas(1),
      tiles = { x: 64, y: 40 };
    for (const [tx, ty] of [
      [0, 0],
      [32, 28],
      [63, 39],
    ] as const) {
      const clientX = 101 + ((tx + 0.5) / tiles.x) * 180,
        clientY = 51 + ((ty + 0.5) / tiles.y) * 160;
      const f = at(box, clientX, clientY);
      expect(Math.floor(f.x * tiles.x)).toBe(tx);
      expect(Math.floor(f.y * tiles.y)).toBe(ty);
      expect(f.x * tiles.x - tx).toBeCloseTo(0.5, 6);
      expect(f.y * tiles.y - ty).toBeCloseTo(0.5, 6);
    }
  });

  it("clamps clicks on the border to the edge of the drawing", () => {
    const box = canvas(1);
    expect(at(box, 100, 50)).toEqual({ x: 0, y: 0 });
    expect(at(box, 282, 212)).toEqual({ x: 1, y: 1 });
  });

  it("matches the bounding rectangle when there is no border", () => {
    const box = canvas(0);
    expect(at(box, 145, 90)).toEqual({ x: 0.25, y: 0.25 });
  });

  it("falls back to the bounding rectangle without a computed border", () => {
    const box = canvas(1, false);
    expect(at(box, 191, 131)).toEqual({ x: 0.5, y: 0.5 });
  });

  it("uses the fractional height, not a rounded clientHeight", () => {
    // In Chromium the 180px-wide minimap is 180 × 120.656 with its 1px
    // border, so its drawing is 178 × 118.656, while clientHeight says 119.
    // On the 72 × 48 map, a click just inside the top of the last tile row
    // is on that row; dividing by 119 put it one row too high.
    const box = canvas(1, true, 178, 118.656),
      rows = 48;
    for (const row of [0, 24, 46, 47]) {
      const y = 51 + ((row + 0.05) / rows) * 118.656;
      expect(Math.floor(at(box, 190, y).y * rows)).toBe(row);
    }
    expect(at(box, 101 + 178, 51 + 118.656)).toEqual({ x: 1, y: 1 });
  });

  it("measures inside the padding too", () => {
    const c = canvas(1);
    const padded = {
      box: c.box,
      style: { ...c.style, paddingLeft: "10px", paddingTop: "10px" },
    };
    expect(minimapFraction(padded.box, padded.style, 111, 61)).toEqual({
      x: 0,
      y: 0,
    });
    expect(minimapFraction(padded.box, padded.style, 281, 211)).toEqual({
      x: 1,
      y: 1,
    });
  });
});
