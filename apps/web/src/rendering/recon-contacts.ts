import { TILE, type Entity, type GameState } from "@bac/shared";

/**
 * Recon contacts (#370): an enemy the player observes while it stands on
 * ground outside the player's own sight: unexplored ground in Classic, and
 * with live sight (#358) any ground out of current sight. Only a recon
 * drone's live sight can show such a piece (`canObserve`), so the battlefield
 * and the minimap both draw it above their shroud or fog while it is seen,
 * and it disappears with the drone's sight. Exploration itself never changes.
 */
export function isReconContact(
  state: Readonly<GameState>,
  entity: Pick<Entity, "owner" | "x" | "y">,
): boolean {
  const sight = state.liveSight ? state.visible?.[0] : state.explored[0];
  if (entity.owner === 0 || !sight?.length) return false;
  const tileX = Math.floor(entity.x / TILE),
    tileY = Math.floor(entity.y / TILE);
  return sight[tileY * state.map.width + tileX] !== 1;
}

/** Flyers sort above the overlay layer (depth 10000), so nothing hides them. */
export const AIR_DEPTH = 20000;
/**
 * Ships sail just below the bridge decks (depth 0, see TerrainRenderer) and
 * above the ground texture, so a ship under a bridge is hidden by its deck.
 */
export const SHIP_DEPTH = -0.25;
/** Above the fog clouds (depth 9000) and below the overlay layer (10000). */
export const CONTACT_DEPTH = 9100;

/**
 * The draw depth of an entity's sprite at screen row `y`. A recon contact
 * is raised above the clouds whatever its domain, so a Gunboat on open
 * water or under a bridge shows like a Tank on land; flyers stay highest.
 */
export function spriteDepth(
  y: number,
  options: { lift: number; water: boolean; contact: boolean },
): number {
  if (options.lift > 0) return AIR_DEPTH + y;
  if (options.contact) return CONTACT_DEPTH + y;
  if (options.water) return SHIP_DEPTH + y * 1e-6;
  return y;
}
