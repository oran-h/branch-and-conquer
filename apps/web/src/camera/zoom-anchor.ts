import type { Point } from "@bac/shared";

/** Keep the world point under a viewport offset stationary while changing zoom. */
export function zoomAnchorCenter(
  center: Point,
  offset: Point,
  oldZoom: number,
  newZoom: number,
): Point {
  const shift = 1 / oldZoom - 1 / newZoom;
  return {
    x: center.x + offset.x * shift,
    y: center.y + offset.y * shift,
  };
}
