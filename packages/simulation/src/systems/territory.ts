import {
  TILE,
  type GameState,
  type PlayerId,
  type ResourceDeposit,
  type TerritoryState,
} from "@bac/shared";
import {
  TERRAIN_ROCK,
  TERRAIN_WATER,
  TERRITORY,
  type TerritoryRules,
} from "@bac/content";
import { headquarters } from "../entities";
import { tileOf } from "../buildings/occupancy";
import { captureBuildings } from "./capture";
import { isExplored } from "./vision";
import { isCamouflaged } from "./camouflage";
import { canTraverseElevation } from "../topography";
import { playerSlot } from "../geometry";

/** Each player's headquarters tile, or undefined when either is missing. */
function hqTiles(
  state: Readonly<GameState>,
):
  | [{ tileX: number; tileY: number }, { tileX: number; tileY: number }]
  | undefined {
  const blue = headquarters(state, 0),
    red = headquarters(state, 1);
  if (!blue || !red) return undefined;
  return [tileOf(blue), tileOf(red)];
}

/**
 * Whether a tile can belong to anyone. Water and rock never do, so the
 * border follows ground units can walk on and a river is crossed only by
 * its bridges (#365).
 */
export function isOwnable(
  state: Readonly<GameState>,
  tileX: number,
  tileY: number,
): boolean {
  const t = state.map.terrain[tileY * state.map.width + tileX];
  return t !== TERRAIN_WATER && t !== TERRAIN_ROCK;
}

const distanceSq = (
  x: number,
  y: number,
  hq: { tileX: number; tileY: number },
) => (x - hq.tileX) ** 2 + (y - hq.tileY) ** 2;

/**
 * The territory at the start of a match: each player owns the tiles within
 * `startRadiusTiles` of its headquarters. A tile within both radii goes to
 * the nearer headquarters, and an exact tie stays neutral.
 */
export function startTerritory(
  state: Readonly<GameState>,
  rules: TerritoryRules = TERRITORY,
): TerritoryState {
  const { width, height } = state.map;
  const owner = Array<number>(width * height).fill(-1);
  const hqs = hqTiles(state);
  if (hqs) {
    const limit = rules.startRadiusTiles ** 2;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        if (!isOwnable(state, x, y)) continue;
        const d0 = distanceSq(x, y, hqs[0]),
          d1 = distanceSq(x, y, hqs[1]);
        if (d0 <= limit && (d1 > limit || d0 < d1)) owner[y * width + x] = 0;
        else if (d1 <= limit && (d0 > limit || d1 < d0))
          owner[y * width + x] = 1;
      }
  }
  return { owner, progress: Array<number>(width * height).fill(0) };
}

/** The tile's owner, or null for a neutral or off-map tile. */
export function territoryOwner(
  state: Readonly<GameState>,
  tileX: number,
  tileY: number,
): PlayerId | null {
  const { width, height } = state.map;
  if (
    !state.territory ||
    tileX < 0 ||
    tileY < 0 ||
    tileX >= width ||
    tileY >= height
  )
    return null;
  const owner = state.territory.owner[tileY * width + tileX];
  return owner === 0 || owner === 1 ? owner : null;
}

/** Whether the tile lies within `coreRadiusTiles` of a headquarters. */
export function isCoreTile(
  state: Readonly<GameState>,
  tileX: number,
  tileY: number,
  rules: TerritoryRules = TERRITORY,
): boolean {
  const hqs = hqTiles(state);
  if (!hqs) return false;
  const limit = rules.coreRadiusTiles ** 2;
  return hqs.some((hq) => distanceSq(tileX, tileY, hq) <= limit);
}

/**
 * Capture progress `player` adds to the tile per update. On the midline it
 * is `baseRate`; near `player`'s own headquarters it grows, and deep in the
 * other player's ground it shrinks to at least `minRate`. `share` compares
 * the tile's distance to each headquarters, so the rule is symmetric.
 */
export function captureRate(
  state: Readonly<GameState>,
  player: PlayerId,
  tileX: number,
  tileY: number,
  rules: TerritoryRules = TERRITORY,
): number {
  const hqs = hqTiles(state);
  return hqs ? rateAt(hqs, player, tileX, tileY, rules) : rules.minRate;
}

type HqTiles = NonNullable<ReturnType<typeof hqTiles>>;

/** `captureRate` with the headquarters tiles already looked up. */
function rateAt(
  hqs: HqTiles,
  player: PlayerId,
  tileX: number,
  tileY: number,
  rules: TerritoryRules,
): number {
  const own = Math.sqrt(distanceSq(tileX, tileY, hqs[player])),
    enemy = Math.sqrt(distanceSq(tileX, tileY, hqs[player === 0 ? 1 : 0]));
  const share = own + enemy === 0 ? 0.5 : enemy / (own + enemy);
  const factor = 1 + (rules.distanceStrength / 100) * (2 * share - 1);
  return Math.max(rules.minRate, Math.floor(rules.baseRate * factor));
}

/**
 * Adds each eligible entity's weight to ownable tiles within its radius that
 * a ground unit could reach from its tile through land or bridges (#950).
 * Water, rock and unclimbable elevation steps block the flood; Euclidean
 * range still caps how far it spreads, so this stays a small local search.
 */
function presence(
  state: Readonly<GameState>,
  rules: TerritoryRules,
): [Int32Array, Int32Array] {
  const { width, height } = state.map;
  const weights: [Int32Array, Int32Array] = [
    new Int32Array(width * height),
    new Int32Array(width * height),
  ];
  const seen = new Uint8Array(width * height);
  let stamp = 1;
  for (const entity of state.entities) {
    const source = rules.presence[entity.kind];
    // Underground troops cannot see or influence the surface (#217/#365).
    // A camouflaged unit takes no ground either: the enemy sees capture
    // progress on explored tiles, which would show where it stands (#321).
    if (
      !source ||
      entity.health <= 0 ||
      entity.construction > 0 ||
      entity.tunnel ||
      isCamouflaged(state, entity)
    )
      continue;
    const startX = Math.floor(entity.x / TILE),
      startY = Math.floor(entity.y / TILE);
    if (
      startX < 0 ||
      startY < 0 ||
      startX >= width ||
      startY >= height ||
      !isOwnable(state, startX, startY)
    )
      continue;
    const reach = source.radiusTiles * TILE,
      limit = reach * reach;
    const tiles = playerSlot(weights, entity.owner);
    if (stamp === 255) {
      seen.fill(0);
      stamp = 1;
    } else stamp++;
    const queue = [startY * width + startX];
    seen[queue[0]!] = stamp;
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q]!;
      const x = i % width,
        y = (i - x) / width;
      const dx = x * TILE + TILE / 2 - entity.x,
        dy = y * TILE + TILE / 2 - entity.y;
      if (dx * dx + dy * dy > limit) continue;
      tiles[i] = (tiles[i] ?? 0) + source.weight;
      for (const [ox, oy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const nx = x + ox,
          ny = y + oy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        if (!isOwnable(state, nx, ny)) continue;
        if (!canTraverseElevation(state, x, y, nx, ny)) continue;
        const ndx = nx * TILE + TILE / 2 - entity.x,
          ndy = ny * TILE + TILE / 2 - entity.y;
        if (ndx * ndx + ndy * ndy > limit) continue;
        const ni = ny * width + nx;
        if (seen[ni] === stamp) continue;
        seen[ni] = stamp;
        queue.push(ni);
      }
    }
  }
  return weights;
}

/**
 * Moves every tile's capture toward the side with more presence there, if
 * that side does not already own it, and turns the tile once the progress
 * reaches the threshold (lower for a neutral tile). Progress decays toward
 * zero when the owner is stronger or nobody is there; equal non-zero
 * presence holds it still. Core tiles never change. Runs after combat, so a
 * unit destroyed this tick neither captures nor defends.
 */
export function updateTerritory(
  state: GameState,
  rules: TerritoryRules = TERRITORY,
): void {
  const territory = state.territory;
  const hqs = hqTiles(state);
  if (!territory || !hqs || state.outcome !== "playing") return;
  const { width, height } = state.map;
  const [blue, red] = presence(state, rules);
  const core = rules.coreRadiusTiles ** 2;
  const { owner, progress } = territory;
  const flipped: number[] = [];
  // What each flipped tile was, so a deferred capture can be undone.
  const before = new Map<number, { owner: number; progress: number }>();
  const decay = (i: number) => {
    const p = progress[i] ?? 0;
    progress[i] =
      p > 0
        ? Math.max(0, p - rules.decayRate)
        : Math.min(0, p + rules.decayRate);
  };
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (distanceSq(x, y, hqs[0]) <= core || distanceSq(x, y, hqs[1]) <= core)
        continue;
      const i = y * width + x;
      // Water and rock belong to nobody; this also clears ownership kept by
      // a snapshot made before they were excluded, without `restore`
      // changing what it loads.
      if (!isOwnable(state, x, y)) {
        owner[i] = -1;
        progress[i] = 0;
        continue;
      }
      const bluePresence = blue[i] ?? 0,
        redPresence = red[i] ?? 0;
      if (bluePresence === redPresence) {
        if (bluePresence === 0) decay(i);
        continue;
      }
      const challenger: PlayerId = bluePresence > redPresence ? 0 : 1;
      if (challenger === owner[i]) {
        decay(i);
        continue;
      }
      const direction = challenger === 0 ? 1 : -1;
      const next =
        (progress[i] ?? 0) + direction * rateAt(hqs, challenger, x, y, rules);
      progress[i] = next;
      const limit =
        owner[i] === -1 ? rules.neutralThreshold : rules.enemyThreshold;
      if (direction * next >= limit) {
        before.set(i, { owner: owner[i]!, progress: direction * (limit - 1) });
        owner[i] = challenger;
        progress[i] = 0;
        flipped.push(i);
      }
    }
  // A building that cannot change hands yet (a Repair Depot whose vehicle
  // cannot get out, #747, or one under an Iron Curtain, #810) keeps its tile,
  // one step short of flipping, so the capture is tried again on the next
  // update while the challenger stays.
  for (const i of captureBuildings(state, flipped)) {
    const was = before.get(i)!;
    owner[i] = was.owner;
    progress[i] = was.progress;
  }
}

/**
 * False when the deposit lies on the other player's territory (#365), unless
 * the rules switch that restriction off (experiments only).
 */
export function depositOpenTo(
  state: Readonly<GameState>,
  owner: PlayerId,
  deposit: Readonly<ResourceDeposit>,
  rules: TerritoryRules = TERRITORY,
): boolean {
  // Salvage is a contested dropped load, collected only by an explicit order.
  if (deposit.salvage || !rules.restrictEnemyDeposits) return true;
  const holder = territoryOwner(
    state,
    Math.floor(deposit.x / TILE),
    Math.floor(deposit.y / TILE),
  );
  return holder === null || holder === owner;
}

/**
 * Plan and admit orders from what the player knows, not hidden ownership:
 * unexplored ground is open. In Classic, explored ground shows its real
 * owner. With live sight (#358) that holds only in current sight; out of
 * sight the player knows the owner it last saw (`rememberedTerritory`), so a
 * refusal never reveals an enemy capture it could not see. The real rule
 * still applies when the Harvester reaches the deposit (`depositOpenTo`).
 */
export function depositKnownOpenTo(
  state: Readonly<GameState>,
  owner: PlayerId,
  deposit: Readonly<ResourceDeposit>,
  rules: TerritoryRules = TERRITORY,
): boolean {
  const x = Math.floor(deposit.x / TILE),
    y = Math.floor(deposit.y / TILE);
  if (!isExplored(state, owner, x, y)) return true;
  const memory = state.rememberedTerritory?.[owner];
  const i = y * state.map.width + x;
  if (state.liveSight && memory && state.visible[owner][i] !== 1) {
    if (deposit.salvage || !rules.restrictEnemyDeposits) return true;
    const holder = memory[i] ?? -1;
    return holder === -1 || holder === owner;
  }
  return depositOpenTo(state, owner, deposit, rules);
}

/**
 * 1 for each tile `player` owns that is 4-connected to its headquarters
 * tile through tiles it owns, else 0. Computed on demand, never stored: the
 * owners are the single source of truth (#365).
 */
export function connectedTerritory(
  state: Readonly<GameState>,
  player: PlayerId,
): Uint8Array {
  const { width, height } = state.map;
  const connected = new Uint8Array(width * height);
  const hq = headquarters(state, player);
  const owner = state.territory?.owner;
  if (!hq || !owner) return connected;
  const { tileX, tileY } = tileOf(hq);
  const start = tileY * width + tileX;
  if (owner[start] !== player) return connected;
  connected[start] = 1;
  const stack = [start];
  while (stack.length > 0) {
    const i = stack.pop()!;
    const x = i % width,
      y = Math.floor(i / width);
    const visit = (j: number) => {
      if (connected[j] === 0 && owner[j] === player) {
        connected[j] = 1;
        stack.push(j);
      }
    };
    if (x > 0) visit(i - 1);
    if (x < width - 1) visit(i + 1);
    if (y > 0) visit(i - width);
    if (y < height - 1) visit(i + width);
  }
  return connected;
}
