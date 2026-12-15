import {
  TILE,
  type Battlefield,
  type Entity,
  type GameState,
  type Point,
} from "@bac/shared";
import type { PlayerId } from "@bac/shared";
import { DEFINITIONS, DRONE_VISION } from "@bac/content";
import { rememberSight } from "./sight-memory";
import { garrisonOccupants } from "../garrisons/state";
import { playerSlot } from "../geometry";

/** A fresh, fully unexplored tile list for each player. */
export function unexplored(map: Battlefield): [number[], number[]] {
  const tiles = map.width * map.height;
  return [Array<number>(tiles).fill(0), Array<number>(tiles).fill(0)];
}

/** Whether `player` has explored the tile; tiles off the map never are. */
export function isExplored(
  state: Readonly<GameState>,
  player: PlayerId,
  tileX: number,
  tileY: number,
): boolean {
  const { width, height } = state.map;
  if (tileX < 0 || tileY < 0 || tileX >= width || tileY >= height) return false;
  return playerSlot(state.explored, player)[tileY * width + tileX] === 1;
}

/**
 * How far `entity` sees now: its definition's vision, or its construction
 * sight while it is still being built (the Observation Tower, #351).
 */
export function visionOf(entity: Readonly<Entity>): number {
  const def = DEFINITIONS[entity.kind];
  return entity.construction > 0 && def.constructionVision !== undefined
    ? def.constructionVision
    : def.vision;
}

/** Whether a tile's centre lies within `entity`'s vision, as exploration uses. */
export function seesTile(
  entity: Readonly<Entity>,
  tileX: number,
  tileY: number,
): boolean {
  if (entity.tunnel) return false;
  const vision = visionOf(entity);
  const dx = tileX * TILE + TILE / 2 - entity.x,
    dy = tileY * TILE + TILE / 2 - entity.y;
  return dx * dx + dy * dy <= vision * vision;
}

/**
 * The tiles `player` counts as in sight, row-major like `map.terrain`: with
 * live sight (#358) those seen on this tick, otherwise every explored tile,
 * so explored ground stays watched for good, as before #358.
 */
export function sightOf(
  state: Readonly<GameState>,
  player: PlayerId,
): readonly number[] {
  return playerSlot(state.liveSight ? state.visible : state.explored, player);
}

/** Whether `player` sees the tile on this tick; tiles off the map never are. */
export function isVisible(
  state: Readonly<GameState>,
  player: PlayerId,
  tileX: number,
  tileY: number,
): boolean {
  const { width, height } = state.map;
  if (tileX < 0 || tileY < 0 || tileX >= width || tileY >= height) return false;
  return sightOf(state, player)[tileY * width + tileX] === 1;
}

/**
 * Recomputes each player's sight for this tick and marks it explored: every
 * tile whose centre lies within the vision of a living entity (`visionOf`,
 * garrisoned Sentinels included), or of a strike drone still in flight, is visible to its owner, and explored from then on.
 * Then updates what each player remembers of enemy buildings and crystal
 * fields (`rememberSight`). Integer arithmetic over a fixed entity and drone
 * order keeps it deterministic; exploration is never undone, while sight is
 * rebuilt from nothing each tick (#358).
 *
 * Without live sight (`state.liveSight`), sight is every explored tile
 * (`sightOf`), so every rule that reads it falls back to the permanent
 * shroud, and nothing needs remembering.
 */
export function revealVision(state: GameState): void {
  state.visible[0].fill(0);
  state.visible[1].fill(0);
  // Units underground in a tunnel see nothing above it; Sentinels inside a
  // strongpoint see from it.
  for (const entity of [...state.entities, ...garrisonOccupants(state)])
    if (entity.health > 0 && !entity.tunnel)
      see(state, entity.owner, entity, visionOf(entity));
  for (const drone of state.drones)
    see(state, drone.owner, drone, DRONE_VISION);
  if (state.liveSight) rememberSight(state);
}

/** Marks every tile whose centre lies within `vision` of `from` as seen. */
function see(
  state: GameState,
  owner: PlayerId,
  from: Readonly<Point>,
  vision: number,
): void {
  const { width, height } = state.map;
  const explored = playerSlot(state.explored, owner),
    visible = playerSlot(state.visible, owner);
  const reach = vision * vision;
  const left = Math.max(0, Math.floor((from.x - vision) / TILE)),
    right = Math.min(width - 1, Math.floor((from.x + vision) / TILE)),
    top = Math.max(0, Math.floor((from.y - vision) / TILE)),
    bottom = Math.min(height - 1, Math.floor((from.y + vision) / TILE));
  for (let y = top; y <= bottom; y++) {
    const dy = y * TILE + TILE / 2 - from.y;
    for (let x = left; x <= right; x++) {
      const dx = x * TILE + TILE / 2 - from.x;
      if (dx * dx + dy * dy <= reach) {
        explored[y * width + x] = 1;
        visible[y * width + x] = 1;
      }
    }
  }
}
