import { TILE, type Entity, type GameState, type Point } from "@bac/shared";
import { tileCenter } from "@bac/content";
import { canStand, findPathTo, walkable } from "../pathfinding";
import { distance } from "../geometry";
import { ARRIVAL_DISTANCE, move } from "./movement";

const SIDES = [
  [0, -1],
  [-1, 0],
  [1, 0],
  [0, 1],
] as const;
const SHORE_REACH = 2 * TILE;

/** Free ground beside locally connected water, never through a wall or land.
 * A boat must actually approach the coast: open-sea Unload has no legal slots.
 */
export function navalLandingSlots(state: GameState, boat: Entity): Point[] {
  const { width } = state.map;
  const cx = Math.floor(boat.x / TILE),
    cy = Math.floor(boat.y / TILE);
  if (!canStand(state, "water", cx, cy)) return [];
  const water = [{ x: cx, y: cy }];
  for (const [dx, dy] of SIDES)
    if (canStand(state, "water", cx + dx, cy + dy))
      water.push({ x: cx + dx, y: cy + dy });
  const slots = new Map<number, Point>();
  for (const wet of water)
    for (const [dx, dy] of SIDES) {
      const x = wet.x + dx,
        y = wet.y + dy;
      const point = tileCenter(x, y);
      if (walkable(state, x, y) && distance(boat, point) <= SHORE_REACH)
        slots.set(y * width + x, point);
    }
  return [...slots.values()].sort(
    (a, b) => distance(boat, a) - distance(boat, b) || a.y - b.y || a.x - b.x,
  );
}

/** Walk to a reachable beach tile rather than trying to walk into water. */
export function approachNavalTransport(
  state: GameState,
  unit: Entity,
  boat: Entity,
): boolean {
  const slots = navalLandingSlots(state, boat);
  if (
    slots.some((point) => distance(unit, point) <= ARRIVAL_DISTANCE) &&
    distance(unit, boat) <= SHORE_REACH + ARRIVAL_DISTANCE
  )
    return true;
  const end = unit.movement?.path.at(-1);
  const cached =
    end && slots.find((point) => point.x === end.x && point.y === end.y);
  let destination = cached;
  if (!destination && state.tick % 10 === unit.id % 10) {
    const goals = new Set(
      slots.map(
        (p) =>
          Math.floor(p.y / TILE) * state.map.width + Math.floor(p.x / TILE),
      ),
    );
    if (goals.size)
      destination = findPathTo(state, unit, (p) =>
        goals.has(
          Math.floor(p.y / TILE) * state.map.width + Math.floor(p.x / TILE),
        ),
      ).at(-1);
  }
  if (destination) move(state, unit, destination);
  return false;
}
