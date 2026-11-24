import { TILE, type Entity, type Point } from "@bac/shared";
import { tileCenter } from "@bac/content";

/** Ordered spawn candidates, also kept free by automatic recruit formations. Red's order mirrors blue's in both axes (#343). */
export function productionExits(hq: Entity): Point[] {
  const sign = hq.owner === 0 ? 1 : -1;
  const exits: Point[] = [];
  for (let ring = 2; ring <= 4; ring++)
    for (let dy = -ring; dy <= ring; dy++)
      exits.push(
        tileCenter(
          Math.floor(hq.x / TILE) + sign * ring,
          Math.floor(hq.y / TILE) + sign * dy,
        ),
      );
  return exits;
}
