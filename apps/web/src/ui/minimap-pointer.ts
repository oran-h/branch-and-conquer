import type { Point } from "@bac/shared";

/** What `minimapFraction` needs from the minimap canvas element. */
export interface MinimapBox {
  getBoundingClientRect(): {
    left: number;
    top: number;
    width: number;
    height: number;
  };
}

/** The canvas's computed border and padding widths, as `getComputedStyle` gives them. */
export type MinimapStyle = Pick<
  CSSStyleDeclaration,
  | "borderLeftWidth"
  | "borderTopWidth"
  | "borderRightWidth"
  | "borderBottomWidth"
  | "paddingLeft"
  | "paddingTop"
  | "paddingRight"
  | "paddingBottom"
>;

/** A CSS length in pixels ("1px", "0.5px"); 0 for anything else. */
function pixels(value: string): number {
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Where a pointer is on the minimap's drawing, as fractions 0 to 1 of its
 * width and height (#331).
 *
 * The drawing fills the canvas's content box, inside its CSS border, so the
 * fraction is measured from there. Measuring from the bounding rectangle,
 * which includes the border, put clicks up to about a third of a tile away
 * from the tile drawn under the pointer.
 *
 * The content box is the bounding rectangle less the computed border and
 * padding, not `clientWidth`/`clientHeight`: those are rounded to whole
 * pixels, while the minimap's height is fractional (`height: auto` on a
 * 180px-wide canvas gives about 120.66px), so dividing by them put some
 * clicks near the bottom one tile row too high. Without a layout (a size of
 * 0), the bounding rectangle is used.
 */
export function minimapFraction(
  box: MinimapBox,
  style: MinimapStyle,
  clientX: number,
  clientY: number,
): Point {
  const rect = box.getBoundingClientRect();
  const insetLeft = pixels(style.borderLeftWidth) + pixels(style.paddingLeft),
    insetTop = pixels(style.borderTopWidth) + pixels(style.paddingTop);
  const width =
      rect.width -
      insetLeft -
      pixels(style.borderRightWidth) -
      pixels(style.paddingRight),
    height =
      rect.height -
      insetTop -
      pixels(style.borderBottomWidth) -
      pixels(style.paddingBottom);
  const laidOut = width > 0 && height > 0;
  const left = rect.left + (laidOut ? insetLeft : 0),
    top = rect.top + (laidOut ? insetTop : 0);
  return {
    x: Math.max(
      0,
      Math.min(1, (clientX - left) / (laidOut ? width : rect.width)),
    ),
    y: Math.max(
      0,
      Math.min(1, (clientY - top) / (laidOut ? height : rect.height)),
    ),
  };
}
