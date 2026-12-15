import type { Entity } from "@bac/shared";
import { tileOf } from "../buildings/occupancy";

/**
 * Preserve the front-strip spawn order. Check the rest of each ring only if the entire front is blocked.
 * Red's order is the half-turn mirror of blue's in both axes, so a mirrored
 * base sends its units out of the mirrored exit (#343).
 */
export function* productionExitTiles(hq: Entity) {
  const { tileX, tileY } = tileOf(hq);
  const forward = hq.owner === 0 ? 1 : -1;
  for (let ring = 2; ring <= 4; ring++) {
    for (let dy = -ring; dy <= ring; dy++) {
      yield { tileX: tileX + forward * ring, tileY: tileY + forward * dy };
    }
  }

  for (let ring = 2; ring <= 4; ring++) {
    // Alternate north and south from front to rear; the side rows own the rear corners.
    for (let dx = ring - 1; dx >= -ring; dx--) {
      yield { tileX: tileX + forward * dx, tileY: tileY - forward * ring };
      yield { tileX: tileX + forward * dx, tileY: tileY + forward * ring };
    }
    for (let dy = 1 - ring; dy < ring; dy++) {
      yield { tileX: tileX - forward * ring, tileY: tileY + forward * dy };
    }
  }
}

/**
 * The tiles where a port may put a new ship: within three tiles of the port,
 * preferring water in front of the port sprite (`dy > 0`), then beside it
 * (`dy === 0`), and only then behind it (`dy < 0`) so newly launched ships
 * appear clearly visible (#364). Within each tier, nearest tiles come first
 * with deterministic row/column tie-breaking.
 */
export function portExitTiles(
  port: Entity,
): { tileX: number; tileY: number }[] {
  const { tileX, tileY } = tileOf(port);
  const tiles: {
    tileX: number;
    tileY: number;
    tier: number;
    distance: number;
  }[] = [];
  for (let dy = -3; dy <= 3; dy++)
    for (let dx = -3; dx <= 3; dx++)
      if (dx !== 0 || dy !== 0)
        tiles.push({
          tileX: tileX + dx,
          tileY: tileY + dy,
          tier: dy > 0 ? 0 : dy === 0 ? 1 : 2,
          distance: dx * dx + dy * dy,
        });
  tiles.sort(
    (a, b) =>
      a.tier - b.tier ||
      a.distance - b.distance ||
      a.tileY - b.tileY ||
      a.tileX - b.tileX,
  );
  return tiles.map(({ tileX, tileY }) => ({ tileX, tileY }));
}
