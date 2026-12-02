import type { Entity, GameCommand, GameState, PlayerId } from "@bac/shared";
import { TICKS_PER_SECOND } from "@bac/shared";
import { DEFINITIONS, IRON_CURTAIN_RADIUS, tileCenter } from "@bac/content";
import { ironCurtainAvailability, tileOf } from "@bac/simulation";

/**
 * The opponent's Iron Curtain (#810), at every difficulty, with the same
 * legal command as the player. It is kept for an emergency:
 *
 * - its headquarters has been hit within `CURTAIN_RECENT_TICKS` and is at
 *   or below `CURTAIN_HQ_HEALTH_SHARE` of its health: cast on it;
 * - otherwise, at least `CURTAIN_ENGAGED_FIGHTERS` of its fighters, hit
 *   within that time, fit in one circle: cast where it covers the most.
 *
 * It decides from its own observation, so a hit from an attacker it cannot
 * see does not count, as for a player.
 */
export const CURTAIN_RECENT_TICKS = 2 * TICKS_PER_SECOND;
export const CURTAIN_HQ_HEALTH_SHARE = 0.6;
export const CURTAIN_ENGAGED_FIGHTERS = 4;

const fighter = (e: Entity) => DEFINITIONS[e.kind].behavior === "combat";

export function ironCurtainTactic(
  state: GameState,
  playerId: PlayerId,
): GameCommand | undefined {
  const hq = state.entities.find(
    (e) => e.owner === playerId && e.kind === "headquarters",
  );
  if (!hq || !ironCurtainAvailability(state, playerId, hq.id).ok)
    return undefined;
  const recent = (e: Entity) =>
    e.lastAttackedTick >= 0 &&
    state.tick - e.lastAttackedTick <= CURTAIN_RECENT_TICKS;
  const cast = (tileX: number, tileY: number): GameCommand => ({
    type: "iron-curtain",
    playerId,
    tick: state.tick,
    headquartersId: hq.id,
    tileX,
    tileY,
  });
  if (hq.health <= hq.maxHealth * CURTAIN_HQ_HEALTH_SHARE && recent(hq)) {
    const { tileX, tileY } = tileOf(hq);
    return cast(tileX, tileY);
  }
  const engaged = state.entities.filter(
    (e) =>
      e.owner === playerId &&
      e.health > 0 &&
      !e.tunnel &&
      fighter(e) &&
      recent(e),
  );
  if (engaged.length < CURTAIN_ENGAGED_FIGHTERS) return undefined;
  // Each engaged fighter's tile is a candidate centre; the first with the
  // most covered wins, in stable entity order.
  let best: { tileX: number; tileY: number; covered: number } | undefined;
  for (const unit of engaged) {
    const { tileX, tileY } = tileOf(unit);
    const centre = tileCenter(tileX, tileY);
    const covered = engaged.filter(
      (e) => Math.hypot(e.x - centre.x, e.y - centre.y) <= IRON_CURTAIN_RADIUS,
    ).length;
    if (!best || covered > best.covered) best = { tileX, tileY, covered };
  }
  return best && best.covered >= CURTAIN_ENGAGED_FIGHTERS
    ? cast(best.tileX, best.tileY)
    : undefined;
}
