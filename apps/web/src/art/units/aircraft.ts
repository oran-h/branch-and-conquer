import { polygon, type Context } from "../drawing";

/**
 * A small swept-wing flyer seen from above, nose to the right like every
 * rotated unit texture. It has no shadow of its own: the entity renderer draws
 * the shadow on the ground and lifts this body above it.
 */
export function drawAircraft(c: Context, accent: string): void {
  // Wings, drawn first so the body overlaps their roots.
  polygon(
    c,
    [
      [38, 28],
      [22, 8],
      [14, 10],
      [24, 29],
    ],
    "#3f5456",
  );
  polygon(
    c,
    [
      [38, 36],
      [22, 56],
      [14, 54],
      [24, 35],
    ],
    "#3f5456",
  );
  // Tail fins.
  polygon(
    c,
    [
      [16, 29],
      [7, 23],
      [6, 27],
      [11, 31],
    ],
    "#3f5456",
  );
  polygon(
    c,
    [
      [16, 35],
      [7, 41],
      [6, 37],
      [11, 33],
    ],
    "#3f5456",
  );
  // Fuselage.
  polygon(
    c,
    [
      [58, 32],
      [40, 26],
      [16, 27],
      [9, 32],
      [16, 37],
      [40, 38],
    ],
    "#617778",
  );
  // Team-colored canopy.
  polygon(
    c,
    [
      [47, 32],
      [40, 28],
      [33, 29],
      [33, 35],
      [40, 36],
    ],
    accent,
  );
}
