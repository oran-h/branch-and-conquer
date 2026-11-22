import { TILE, type Entity, type GameState, type PlayerId } from "@bac/shared";
import { DRONE_BLAST_TILES, DRONE_MAX_STOCK } from "@bac/content";
import { droneBlastCanHit } from "@bac/simulation";

/**
 * The opponent's strike-drone strategy (#159). It uses the same command and
 * stock as the player and decides every 20 ticks with the rest of its plan:
 *
 * 1. Defend: enemy forces near its headquarters are struck as soon as a
 *    target is worth it, before they reach the base.
 * 2. Break defenses: a Turret or Sniper Tower is a prime target, worth a
 *    drone on its own, so the next attack wave meets less fire.
 * 3. Don't waste renewal: with a full stock, the next drone would be lost,
 *    so it strikes the best target worth anything at all.
 * 4. Otherwise it saves drones for a clustered target: a group of three or
 *    more, or a Tank or loaded Harvester with company.
 *
 * Never during the opening, never where its own pieces would be caught
 * (friendly fire is on), never for pieces the blast spares (headquarters,
 * Aircraft), and never at a tile
 * one of its drones is already flying to. Like the player, it aims only at
 * ground it has explored. Ties go to the lowest tile index,
 * so the choice is deterministic.
 */

/** The opponent waits this long before its first drone (2 minutes). */
export const FIRST_DRONE_TICK = 2400;
/** A target this valuable is worth a drone without any other reason. */
export const CLUSTER_SCORE = 4;
/** With the base threatened or the stock full, this is enough. */
export const URGENT_SCORE = 2;
/** Enemies this close to its headquarters count as a threat to the base. */
export const DEFENSE_RANGE = 8000;

/** How much a piece is worth hitting: defenses most, then heavy targets. */
export function pieceValue(piece: Entity): number {
  if (piece.kind === "turret" || piece.kind === "sniper-tower") return 3;
  if (piece.kind === "tank" || piece.kind === "artillery") return 2;
  if (piece.kind === "harvester") return piece.cargo > 0 ? 2 : 1;
  return 1;
}

const tileOf = (x: number, y: number) => ({
  x: Math.floor(x / TILE),
  y: Math.floor(y / TILE),
});

/**
 * Scores a strike at every tile under an enemy piece: each enemy piece in
 * the blast counts its value, doubled on the target tile itself. Returns
 * the best tile worth at least `minimum`, or null.
 */
function bestStrike(
  state: Readonly<GameState>,
  playerId: PlayerId,
  minimum: number,
  near?: { x: number; y: number; range: number },
): { tileX: number; tileY: number; score: number } | null {
  const reach = DRONE_BLAST_TILES;
  // Only what the blast can damage counts, for either side: an immune
  // piece (a headquarters, an Aircraft) is neither worth a strike nor a
  // reason to hold one back.
  const pieces = state.entities.filter(droneBlastCanHit);
  const aimed = new Set(
    state.drones
      .filter((d) => d.owner === playerId)
      .map((d) => d.tileY * state.map.width + d.tileX),
  );
  let best: { tileX: number; tileY: number; score: number } | null = null;
  const seen = new Set<number>();
  for (const candidate of pieces) {
    if (candidate.owner === playerId) continue;
    if (
      near &&
      Math.hypot(candidate.x - near.x, candidate.y - near.y) > near.range
    )
      continue;
    const { x: tileX, y: tileY } = tileOf(candidate.x, candidate.y);
    const index = tileY * state.map.width + tileX;
    if (seen.has(index) || aimed.has(index)) continue;
    // The launch rule: only explored ground can be targeted.
    if (state.explored[playerId][index] !== 1) continue;
    seen.add(index);
    let score = 0,
      own = false;
    for (const piece of pieces) {
      const tile = tileOf(piece.x, piece.y);
      const dx = Math.abs(tile.x - tileX),
        dy = Math.abs(tile.y - tileY);
      if (dx > reach || dy > reach) continue;
      if (piece.owner === playerId) {
        own = true;
        break;
      }
      score += pieceValue(piece) * (dx === 0 && dy === 0 ? 2 : 1);
    }
    if (own || score < minimum) continue;
    const bestIndex = best ? best.tileY * state.map.width + best.tileX : 0;
    if (
      !best ||
      score > best.score ||
      (score === best.score && index < bestIndex)
    )
      best = { tileX, tileY, score };
  }
  return best;
}

/** Where the opponent sends a drone now, following the strategy above. */
export function droneTarget(
  state: Readonly<GameState>,
  playerId: PlayerId,
): { tileX: number; tileY: number } | null {
  if (state.tick < FIRST_DRONE_TICK) return null;
  const hq = state.entities.find(
    (e) => e.owner === playerId && e.kind === "headquarters",
  );
  const pick = (
    found: { tileX: number; tileY: number } | null,
  ): { tileX: number; tileY: number } | null =>
    found && { tileX: found.tileX, tileY: found.tileY };
  // 1. Defend the base.
  if (hq) {
    const threat = bestStrike(state, playerId, URGENT_SCORE, {
      x: hq.x,
      y: hq.y,
      range: DEFENSE_RANGE,
    });
    if (threat) return pick(threat);
  }
  // 2–4. A defense or a cluster anywhere; anything worth a drone when full.
  const full = state.players[playerId].drones >= DRONE_MAX_STOCK;
  return pick(bestStrike(state, playerId, full ? URGENT_SCORE : CLUSTER_SCORE));
}
