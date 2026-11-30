import type { GameState, PlayerId } from "@bac/shared";

/**
 * Removes enemy mines under a structure that was just placed.
 *
 * Remote sites (Refinery, Port, Tunnel Entrance) may be built on a tile with a
 * hidden enemy mine, so the build does not leak where the mine is. Once the
 * structure stands there, no unit can step on the tile again, so the mine
 * could never fire and would keep using one of its owner's mine slots (#831).
 * The builder's own mines are left alone: placement already refuses them.
 */
export function clearEnemyMinesUnder(
  state: GameState,
  owner: PlayerId,
  tiles: readonly { tileX: number; tileY: number }[],
): void {
  state.mines = state.mines.filter(
    (mine) =>
      mine.owner === owner ||
      !tiles.some((t) => t.tileX === mine.tileX && t.tileY === mine.tileY),
  );
}
