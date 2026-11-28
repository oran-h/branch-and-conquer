import {
  TILE,
  type Battlefield,
  type Entity,
  type GameState,
} from "@bac/shared";
import type { PlayerId } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import { garrisonOccupants } from "../garrisons/state";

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
  return state.explored[player][tileY * width + tileX] === 1;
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
 * Marks every tile whose centre lies within a living entity's vision as
 * explored by its owner. Integer arithmetic over a fixed entity order keeps
 * it deterministic; exploration is never undone.
 */
export function revealVision(state: GameState): void {
  const { width, height } = state.map;
  for (const entity of [...state.entities, ...garrisonOccupants(state)]) {
    if (entity.health <= 0 || entity.tunnel) continue;
    const explored = state.explored[entity.owner];
    const vision = visionOf(entity),
      reach = vision * vision;
    const left = Math.max(0, Math.floor((entity.x - vision) / TILE)),
      right = Math.min(width - 1, Math.floor((entity.x + vision) / TILE)),
      top = Math.max(0, Math.floor((entity.y - vision) / TILE)),
      bottom = Math.min(height - 1, Math.floor((entity.y + vision) / TILE));
    for (let y = top; y <= bottom; y++) {
      const dy = y * TILE + TILE / 2 - entity.y;
      for (let x = left; x <= right; x++) {
        const dx = x * TILE + TILE / 2 - entity.x;
        if (dx * dx + dy * dy <= reach) explored[y * width + x] = 1;
      }
    }
  }
}
