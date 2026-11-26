import { TILE, type GameState, type ResourceDeposit } from "@bac/shared";
import {
  BLOOM_AMOUNT,
  bloomColumns,
  BLOOM_FIRST_TICK,
  BLOOM_INTERVAL_TICKS,
  BLOOM_MAX_PAIRS,
  BLOOM_SPACING_TILES,
  CRYSTAL_REGROW_AMOUNT,
  CRYSTAL_REGROW_TICKS,
  TERRAIN_OPEN,
  tileCenter,
} from "@bac/content";
import { blockedByStructure } from "../buildings/occupancy";
import { headquarters } from "../entities";
import { distance } from "../geometry";
import { walkable } from "../pathfinding";
import { nextRandom } from "../random";

const tileOfDeposit = (d: ResourceDeposit) => ({
  tileX: Math.floor(d.x / TILE),
  tileY: Math.floor(d.y / TILE),
});

/** Whether a bloom pair is due on this tick. Derived from the tick, so no extra state. */
export function bloomDue(tick: number): boolean {
  return (
    tick >= BLOOM_FIRST_TICK &&
    (tick - BLOOM_FIRST_TICK) % BLOOM_INTERVAL_TICKS === 0
  );
}

/** Ticks until the next bloom pair is due (0 on the tick it is). */
export function ticksUntilBloom(tick: number): number {
  if (tick <= BLOOM_FIRST_TICK) return BLOOM_FIRST_TICK - tick;
  const since = (tick - BLOOM_FIRST_TICK) % BLOOM_INTERVAL_TICKS;
  return since === 0 ? 0 : BLOOM_INTERVAL_TICKS - since;
}

/**
 * Tiles where a bloom pair could grow, in stable row-major order: in the
 * middle band, open ground for the tile and its point-mirror (the map is
 * symmetric under a half turn, so the pair is equally fair to both sides),
 * and spaced away from every crystal field.
 */
export function bloomSites(
  state: Readonly<GameState>,
): { tileX: number; tileY: number }[] {
  const { width, height } = state.map;
  const fields = state.map.deposits.map(tileOfDeposit);
  // Open ground only: not forest, mud or a bridge, which units can cross
  // but where a field would hide in the scenery or block a crossing.
  const open = (x: number, y: number) =>
    state.map.terrain[y * width + x] === TERRAIN_OPEN &&
    walkable(state as GameState, x, y) &&
    !blockedByStructure(state, x, y) &&
    fields.every(
      (f) =>
        Math.max(Math.abs(f.tileX - x), Math.abs(f.tileY - y)) >=
        BLOOM_SPACING_TILES,
    );
  const sites = [];
  const { min, max } = bloomColumns(width);
  for (let y = 1; y < height - 1; y++)
    for (let x = min; x <= max; x++) {
      const mx = width - 1 - x,
        my = height - 1 - y;
      // Each pair once: the member that comes first in row-major order.
      if (y * width + x >= my * width + mx) continue;
      if (
        Math.max(Math.abs(mx - x), Math.abs(my - y)) < BLOOM_SPACING_TILES ||
        !open(x, y) ||
        !open(mx, my)
      )
        continue;
      sites.push({ tileX: x, tileY: y });
    }
  return sites;
}

/**
 * Regrows native fields toward capacity on each regrowth pulse (blooms and
 * salvage piles never regrow). Crystals
 * spread from crystals: a field mined down to nothing stays spent, so
 * players choose between stripping a field now and leaving it to recover.
 */
function regrow(state: GameState): void {
  if (state.tick === 0 || state.tick % CRYSTAL_REGROW_TICKS !== 0) return;
  for (const deposit of state.map.deposits)
    if (
      !deposit.bloom &&
      !deposit.salvage &&
      deposit.amount > 0 &&
      deposit.amount < deposit.capacity
    )
      deposit.amount = Math.min(
        deposit.capacity,
        deposit.amount + CRYSTAL_REGROW_AMOUNT,
      );
}

/**
 * A deposit id never used before in this match. Taken from the same
 * serialized counter as entity ids and salvage piles, and skipping any id a
 * deposit already holds, so a bloom that replaces a spent one never inherits
 * its id: the renderer's crystals and any harvest order keep meaning the
 * field they were made for.
 */
function freshDepositId(state: GameState): number {
  let id = state.nextId++;
  while (state.map.deposits.some((d) => d.id === id)) id = state.nextId++;
  return id;
}

/**
 * Grows a mirrored bloom pair when one is due and there is room for it: at
 * most `BLOOM_MAX_PAIRS` pairs' worth of live bloom fields (four), counting
 * the incoming pair. Pairs are not tracked as pairs: three live fields block
 * the next pair, while two live fields (even one left from each of two pairs)
 * still admit it.
 */
function bloom(state: GameState): void {
  if (!bloomDue(state.tick)) return;
  const live = state.map.deposits.filter((d) => d.bloom && d.amount > 0);
  if (live.length + 2 > 2 * BLOOM_MAX_PAIRS) return;
  const sites = bloomSites(state);
  if (!sites.length) return;
  const site = sites[Math.floor(nextRandom(state) * sites.length)]!;
  const { width, height } = state.map;
  for (const { tileX, tileY } of [
    site,
    { tileX: width - 1 - site.tileX, tileY: height - 1 - site.tileY },
  ]) {
    const deposit: ResourceDeposit = {
      id: freshDepositId(state),
      ...tileCenter(tileX, tileY),
      amount: BLOOM_AMOUNT,
      capacity: BLOOM_AMOUNT,
      bloom: true,
    };
    state.map.deposits.push(deposit);
    // Announced to the side whose headquarters is nearer, for its alert.
    const blue = headquarters(state, 0),
      red = headquarters(state, 1);
    const owner =
      blue && red && distance(red, deposit) < distance(blue, deposit) ? 1 : 0;
    state.events.push({
      tick: state.tick,
      type: "crystal-bloom",
      entityId: deposit.id,
      owner,
      from: { x: deposit.x, y: deposit.y },
      to: { x: deposit.x, y: deposit.y },
    });
  }
}

/** Spent blooms leave the map; native fields stay and regrow. */
function clearSpentBlooms(state: GameState): void {
  if (state.map.deposits.some((d) => d.bloom && d.amount <= 0))
    state.map.deposits = state.map.deposits.filter(
      (d) => !d.bloom || d.amount > 0,
    );
}

/** The living crystal fields: regrowth, blooms and spent blooms, once per tick. */
export function resolveCrystals(state: GameState): void {
  clearSpentBlooms(state);
  regrow(state);
  bloom(state);
}
