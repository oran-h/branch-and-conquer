import { TERRITORY, tileCenter } from "@bac/content";
import type { Entity, EntityKind, GameState, PlayerId } from "@bac/shared";
import { createGame, headquarters, spawnEntity, tileOf } from "@bac/simulation";

/** Test helpers for building capture (#365 phase 2). */

/** Only both headquarters remain, so nothing else moves the border. */
export function battlefield(): GameState {
  const state = createGame();
  state.entities = state.entities.filter((e) => e.kind === "headquarters");
  return state;
}

/** The first open tile at least 20 tiles east of the blue headquarters. */
export function farTile(state: GameState, skip = 0) {
  const hq = tileOf(headquarters(state, 0)!);
  let seen = 0;
  for (let dx = 20; dx < 30; dx++)
    for (const dy of [0, -1, 1, -2, 2]) {
      const x = hq.tileX + dx,
        y = hq.tileY + dy;
      if (state.map.terrain[y * state.map.width + x] === 0 && seen++ === skip)
        return { x, y };
    }
  throw new Error("No open tile found");
}

/** A building of `kind` standing on a tile that `owner` owns. */
export function buildingOn(
  state: GameState,
  kind: EntityKind,
  owner: PlayerId,
  tile: { x: number; y: number },
): Entity {
  state.territory!.owner[tile.y * state.map.width + tile.x] = owner;
  return spawnEntity(state, kind, owner, tileCenter(tile.x, tile.y));
}

/**
 * Stages the tile so the next `updateTerritory` flips it to `challenger`:
 * enough of its tanks stand on it to outweigh any defence, and progress
 * sits one short of the threshold.
 */
export function stageFlip(
  state: GameState,
  tile: { x: number; y: number },
  challenger: PlayerId,
): void {
  for (let n = 0; n < 4; n++)
    spawnEntity(state, "tank", challenger, tileCenter(tile.x, tile.y));
  state.territory!.progress[tile.y * state.map.width + tile.x] =
    (challenger === 1 ? -1 : 1) * (TERRITORY.enemyThreshold - 1);
}
