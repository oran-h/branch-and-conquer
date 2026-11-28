import { TILE, type Entity, type Point } from "@bac/shared";
import { tileCenter } from "@bac/content";
import { distance } from "@bac/simulation";
import { issue, observed } from "../game/session";

/** A mine click sends one selected dog and preserves the rest of the group's orders. */
export function orderMineDisarm(units: Entity[], destination: Point): boolean {
  const dogs = units.filter(
    (unit) => unit.kind === "robot-dog" && unit.owner === 0 && unit.health > 0,
  );
  if (dogs.length === 0) return false;
  const tileX = Math.floor(destination.x / TILE);
  const tileY = Math.floor(destination.y / TILE);
  const mine = observed().mines.find(
    (candidate) =>
      candidate.owner !== 0 &&
      candidate.tileX === tileX &&
      candidate.tileY === tileY,
  );
  if (mine?.id === undefined) return false;
  const center = tileCenter(tileX, tileY);
  const dog = dogs.sort(
    (a, b) => distance(a, center) - distance(b, center) || a.id - b.id,
  )[0]!;
  issue({ type: "disarm-mine", dogId: dog.id, mineId: mine.id });
  return true;
}
