import { availableInMode } from "@bac/content";
import { extractorClaim } from "../systems/extraction";
import {
  TERRAIN_RAMP,
  TICKS_PER_SECOND,
  TILE,
  VANTAGE_BUILD_RADIUS_TILES,
  type BuildingKind,
  type CommandResult,
  type ConstructibleKind,
  type GameState,
  type PlayerId,
} from "@bac/shared";
import {
  BUILD_LIMIT,
  BUILD_RADIUS_TILES,
  CONSTRUCTIBLE_KINDS,
  DEFINITIONS,
  FOOTPRINT,
  HEADQUARTERS_CLEARANCE_TILES,
  isConstructibleKind,
  REFINERY_RADIUS_TILES,
} from "@bac/content";
import { headquarters } from "../entities";
import { connectedTerritory, isOwnable } from "../systems/territory";
import { walkable } from "../pathfinding";
import { isExplored } from "../systems/vision";
import { canObserve, pointExplored } from "../observation";
import { availableCredits } from "../commands/available-credits";
import {
  canTraverseElevation,
  controlledVantagePoints,
  isVantageTile,
  tileElevation,
} from "../topography";
import {
  blockedByStructure,
  footprintCovers,
  isBuilding,
  isGroundUnit,
  tileOf,
} from "./occupancy";

/** Terrain code of water, and the four tiles beside a tile. */
const WATER = 2;
const SIDES = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

export interface PlacementOptions {
  /** Count commands already queued this tick (validation), or not (execution). */
  includeQueued?: boolean;
}

/** Ticks until `owner` may place another building (0 when ready). */
export function buildCooldownRemaining(
  state: Readonly<GameState>,
  owner: PlayerId,
): number {
  return Math.max(0, state.players[owner].nextBuildTick - state.tick);
}

/** Every tile a building of `kind` would cover if placed on (tileX, tileY). */
export function footprintTiles(
  kind: BuildingKind,
  tileX: number,
  tileY: number,
): { x: number; y: number }[] {
  const half = FOOTPRINT[kind];
  const tiles = [];
  for (let y = tileY - half; y <= tileY + half; y++)
    for (let x = tileX - half; x <= tileX + half; x++) tiles.push({ x, y });
  return tiles;
}

/**
 * Whether `owner` may build on any tile covering (tileX, tileY): a site's
 * centre lies within the build radius of their headquarters, and its
 * footprint may reach a little further. Nobody may lay a mine here, so the
 * only mines on a buildable tile are the builder's own.
 */
export function inBuildArea(
  state: Readonly<GameState>,
  owner: PlayerId,
  tileX: number,
  tileY: number,
): boolean {
  const hq = headquarters(state, owner);
  if (!hq) return false;
  // Exact for square footprints: the tile is covered when some site centre
  // within BUILD_RADIUS_TILES lies within the largest footprint's half-size
  // of it. (A radius plus the half-size misses a 3×3 footprint's corners.)
  const home = tileOf(hq),
    half = Math.max(...CONSTRUCTIBLE_KINDS.map((kind) => FOOTPRINT[kind]));
  for (let dy = -half; dy <= half; dy++)
    for (let dx = -half; dx <= half; dx++)
      if (
        Math.hypot(tileX + dx - home.tileX, tileY + dy - home.tileY) <=
        BUILD_RADIUS_TILES
      )
        return true;
  return false;
}

/**
 * Whether the tile itself is a legal site, independent of credits and the
 * cooldown. The placement preview uses this to colour the ghost.
 */
export function siteCheck(
  state: Readonly<GameState>,
  owner: PlayerId,
  kind: Exclude<BuildingKind, "headquarters">,
  tileX: number,
  tileY: number,
  { withinBuildRadius = true }: { withinBuildRadius?: boolean } = {},
): CommandResult {
  if (!availableInMode(kind, state.mode))
    return { ok: false, reason: "Naval Warfare supports Port construction." };
  const { width, height, terrain } = state.map;
  const hq = headquarters(state, owner);
  if (!hq) return { ok: false, reason: "Your headquarters is required." };
  const tiles = footprintTiles(kind, tileX, tileY);
  for (const { x, y } of tiles) {
    if (x < 0 || y < 0 || x >= width || y >= height)
      return { ok: false, reason: "Choose a tile inside the battlefield." };
  }
  if (kind === "refinery") {
    // Explore the site and its HQ-clearance margin before checking occupancy.
    // This guarantees any HQ close enough to block the build is observed.
    for (
      let y = Math.max(0, tileY - HEADQUARTERS_CLEARANCE_TILES);
      y <= Math.min(height - 1, tileY + HEADQUARTERS_CLEARANCE_TILES);
      y++
    )
      for (
        let x = Math.max(0, tileX - HEADQUARTERS_CLEARANCE_TILES);
        x <= Math.min(width - 1, tileX + HEADQUARTERS_CLEARANCE_TILES);
        x++
      )
        if (!isExplored(state, owner, x, y))
          return {
            ok: false,
            reason: "Explore the ground around that site first.",
          };
    const nearDeposit = state.map.deposits.some(
      (deposit) =>
        deposit.amount > 0 &&
        pointExplored(state, owner, deposit) &&
        Math.hypot(
          tileX - Math.floor(deposit.x / TILE),
          tileY - Math.floor(deposit.y / TILE),
        ) <= REFINERY_RADIUS_TILES,
    );
    if (!nearDeposit)
      return {
        ok: false,
        reason: "Build the Refinery near an active crystal deposit.",
      };
  }
  // A Crystal Extractor needs a free crystal field in reach (#350).
  if (kind === "crystal-extractor") {
    const claim = extractorClaim(state, owner, tileX, tileY);
    if (!claim.ok) return claim;
  }
  // Water and rock never belong to anyone (#365); say why the site is
  // refused instead of pointing at territory.
  if (tiles.some(({ x, y }) => !isOwnable(state, x, y)))
    return { ok: false, reason: "Terrain blocks construction there." };
  if (kind === "tunnel-entrance" && !isExplored(state, owner, tileX, tileY))
    return { ok: false, reason: "Explore that ground first." };
  // Territory (#365): every footprint tile on the builder's own territory,
  // connected to its headquarters. The cheap ownership test comes first, so
  // the flood fill runs only for owned sites.
  const owned = tiles.every(
    ({ x, y }) => state.territory?.owner[y * width + x] === owner,
  );
  const islandPort = state.mode === "naval" && kind === "port" && owned;
  const connected =
    owned && !islandPort ? connectedTerritory(state, owner) : undefined;
  const onTerritory =
    islandPort ||
    (!!connected && tiles.every(({ x, y }) => connected[y * width + x] === 1));
  const siteElevation = tileElevation(state, tileX, tileY);
  const withinVantage =
    kind !== "refinery" &&
    kind !== "port" &&
    kind !== "tunnel-entrance" &&
    controlledVantagePoints(state, owner).some(
      (vp) =>
        Math.hypot(tileX - vp.tileX, tileY - vp.tileY) <=
          VANTAGE_BUILD_RADIUS_TILES &&
        (tileElevation(state, vp.tileX, vp.tileY) === siteElevation ||
          terrain[tileY * width + tileX] === TERRAIN_RAMP),
    );
  if (withinBuildRadius && !onTerritory && !withinVantage)
    return {
      ok: false,
      reason:
        state.mode === "naval" && kind === "port"
          ? "Secure the island coast with your Sentinels before building a Port."
          : "Build on your territory, connected to your headquarters.",
    };
  if (kind === "port") {
    // A port needs a river bank, which can be far from home: the player must
    // have seen the ground (so building does not reveal unexplored terrain),
    // and the footprint must be open land that touches water.
    if (!tiles.every(({ x, y }) => isExplored(state, owner, x, y)))
      return { ok: false, reason: "Explore that ground first." };
    const waterAt = (x: number, y: number) =>
      x >= 0 &&
      y >= 0 &&
      x < width &&
      y < height &&
      terrain[y * width + x] === WATER;
    const onBank = tiles.some(({ x, y }) =>
      SIDES.some(([dx, dy]) => waterAt(x + dx, y + dy)),
    );
    if (!onBank) return { ok: false, reason: "Build a port on a river bank." };
  }
  // New recruits are ordered to the rally tile; a building there would leave
  // them pushing against it forever.
  const rallies = [hq.rally, ...Object.values(hq.rallyOverrides ?? {})].map(
    tileOf,
  );
  const remote =
    kind === "port" || kind === "refinery" || kind === "tunnel-entrance";
  for (const { x, y } of tiles) {
    if (terrain[y * width + x] === TERRAIN_RAMP || isVantageTile(state, x, y))
      return { ok: false, reason: "Keep ramps and vantage points clear." };
    if (terrain[y * width + x] !== 0)
      return { ok: false, reason: "Terrain blocks construction there." };
    for (const entity of state.entities) {
      if (
        isBuilding(entity) &&
        entity.kind === "headquarters" &&
        footprintCovers(entity, x, y, HEADQUARTERS_CLEARANCE_TILES)
      )
        return { ok: false, reason: "Keep the headquarters exits clear." };
    }
    if (state.trenches.some((t) => t.tileX === x && t.tileY === y))
      return { ok: false, reason: "A trench blocks construction there." };
    if (blockedByStructure(state, x, y))
      return { ok: false, reason: "Another building is in the way." };
    if (rallies.some((rally) => x === rally.tileX && y === rally.tileY))
      return {
        ok: false,
        reason: "Move the rally point before building here.",
      };
    // A mine only fires when an enemy unit steps on its tile; under a building
    // nothing can, so it would stay on the map (and count towards the mine
    // limit) without ever being able to trigger.
    // Remote sites must not reveal enemy mines or units. A successful
    // refinery build clears any enemy mine under its footprint.
    if (
      state.mines.some(
        (m) => m.tileX === x && m.tileY === y && (!remote || m.owner === owner),
      )
    )
      return { ok: false, reason: "Mine occupies this tile." };
    if (
      state.map.deposits.some(
        (d) =>
          d.amount > 0 &&
          Math.floor(d.x / TILE) === x &&
          Math.floor(d.y / TILE) === y,
      )
    )
      return { ok: false, reason: "Crystals are in the way." };
    if (
      state.entities.some((e) => {
        if (!isGroundUnit(e) || e.health <= 0) return false;
        if (remote && e.owner !== owner && !canObserve(state, owner, e))
          return false;
        const t = tileOf(e);
        return t.tileX === x && t.tileY === y;
      })
    )
      return { ok: false, reason: "Units are in the way." };
  }
  if (kind === "refinery") {
    if (!hasExploredDetour(state, owner, tileX, tileY))
      return {
        ok: false,
        reason: "Leave a walkable route around the site on explored ground.",
      };
  } else if (!keepsMapConnected(state, tiles))
    return { ok: false, reason: "That would wall off part of the map." };
  return { ok: true };
}

/**
 * A refinery occupies one tile. Every walkable edge into it must have a
 * detour through explored ground. Any path through the site can then use
 * that detour, regardless of hidden structures elsewhere on the map.
 */
function hasExploredDetour(
  state: Readonly<GameState>,
  owner: PlayerId,
  tileX: number,
  tileY: number,
): boolean {
  const { width } = state.map;
  const open = (x: number, y: number) =>
    isExplored(state, owner, x, y) && walkable(state, x, y);
  const exits = SIDES.flatMap(([dx, dy]) => {
    const x = tileX + dx;
    const y = tileY + dy;
    return open(x, y) && canTraverseElevation(state, tileX, tileY, x, y)
      ? [y * width + x]
      : [];
  });
  if (exits.length < 2) return true;
  const queue = [exits[0]!];
  const seen = new Set([queue[0]!, tileY * width + tileX]);
  for (
    let i = 0;
    i < queue.length && !exits.every((exit) => seen.has(exit));
    i++
  ) {
    const tile = queue[i]!;
    const x = tile % width;
    const y = Math.floor(tile / width);
    for (const [dx, dy] of SIDES) {
      const nx = x + dx;
      const ny = y + dy;
      const next = ny * width + nx;
      if (
        !open(nx, ny) ||
        seen.has(next) ||
        !canTraverseElevation(state, x, y, nx, ny)
      )
        continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return exits.every((exit) => seen.has(exit));
}

/** Tiles reachable on foot from the first headquarters' exits. */
function reachableTiles(
  state: Readonly<GameState>,
  blocked: ReadonlySet<number>,
): Uint8Array {
  const { width, height } = state.map;
  const seen = new Uint8Array(width * height);
  const open = (x: number, y: number) =>
    !blocked.has(y * width + x) && walkable(state as GameState, x, y);
  const hq = state.entities.find(
    (e): e is typeof e & { kind: "headquarters" } =>
      isBuilding(e) && e.kind === "headquarters",
  );
  if (!hq) return seen;
  const { tileX, tileY } = tileOf(hq);
  const ring = FOOTPRINT.headquarters + 1;
  const queue: number[] = [];
  for (let y = tileY - ring; y <= tileY + ring; y++)
    for (let x = tileX - ring; x <= tileX + ring; x++)
      if (
        Math.max(Math.abs(x - tileX), Math.abs(y - tileY)) === ring &&
        x >= 0 &&
        y >= 0 &&
        x < width &&
        y < height &&
        open(x, y)
      ) {
        seen[y * width + x] = 1;
        queue.push(y * width + x);
      }
  for (let read = 0; read < queue.length; read++) {
    const tile = queue[read]!;
    const x = tile % width,
      y = Math.floor(tile / width);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const nx = x + dx,
        ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const next = ny * width + nx;
      if (
        seen[next] ||
        !open(nx, ny) ||
        !canTraverseElevation(state as GameState, x, y, nx, ny)
      )
        continue;
      seen[next] = 1;
      queue.push(next);
    }
  }
  return seen;
}

/**
 * Walling off is not allowed: after blocking `extra` tiles, every tile that
 * was reachable on foot must stay reachable (apart from the blocked tiles
 * themselves). This keeps every route between the headquarters open and
 * prevents trapping a pocket against rocks, for any footprint size.
 */
export function keepsMapConnected(
  state: Readonly<GameState>,
  extra: readonly { x: number; y: number }[],
): boolean {
  const width = state.map.width;
  const blocked = new Set(extra.map(({ x, y }) => y * width + x));
  const before = reachableTiles(state, new Set());
  const after = reachableTiles(state, blocked);
  for (let tile = 0; tile < before.length; tile++)
    if (before[tile] && !after[tile] && !blocked.has(tile)) return false;
  return true;
}

/** Full placement rules shared by validation, execution, the preview and the opponent. */
export function placementCheck(
  state: Readonly<GameState>,
  owner: PlayerId,
  kind: unknown,
  tileX: unknown,
  tileY: unknown,
  { includeQueued = true }: PlacementOptions = {},
): CommandResult {
  const ready = buildReadiness(state, owner, kind, { includeQueued });
  if (!ready.ok) return ready;
  if (!Number.isSafeInteger(tileX) || !Number.isSafeInteger(tileY))
    return { ok: false, reason: "Choose a tile inside the battlefield." };
  return siteCheck(
    state,
    owner,
    kind as ConstructibleKind,
    tileX as number,
    tileY as number,
  );
}

/**
 * Whether `owner` can start placing `kind` at all: known type, headquarters
 * standing, cooldown over, nothing already ordered, and enough credits.
 * The build button uses this before a site is chosen.
 */
export function buildReadiness(
  state: Readonly<GameState>,
  owner: PlayerId,
  kind: unknown,
  { includeQueued = true }: PlacementOptions = {},
): CommandResult {
  if (!isConstructibleKind(kind))
    return { ok: false, reason: "Unknown building type." };
  if (!availableInMode(kind, state.mode))
    return { ok: false, reason: "Naval Warfare supports Port construction." };
  if (!headquarters(state, owner))
    return { ok: false, reason: "Your headquarters is required." };
  const limit = BUILD_LIMIT[kind];
  if (
    limit !== undefined &&
    state.entities.filter(
      (e) => e.kind === kind && e.owner === owner && e.health > 0,
    ).length >= limit
  )
    return {
      ok: false,
      reason: `You can have only ${limit} ${DEFINITIONS[kind].name}.`,
    };
  const cooldown = buildCooldownRemaining(state, owner);
  if (cooldown > 0)
    return {
      ok: false,
      reason: `Next building in ${Math.ceil(cooldown / TICKS_PER_SECOND)} s.`,
    };
  if (
    includeQueued &&
    state.commands.some(
      (c) =>
        (c.type === "build" || c.type === "build-tunnel") &&
        c.playerId === owner,
    )
  )
    return { ok: false, reason: "Construction is already ordered." };
  const credits = includeQueued
    ? availableCredits(state, owner)
    : state.players[owner].credits;
  if (credits < DEFINITIONS[kind].cost)
    return { ok: false, reason: "Not enough credits." };
  return { ok: true };
}

/** Whether a building is still being constructed (and therefore inactive). */
export function underConstruction(entity: { construction: number }): boolean {
  return entity.construction > 0;
}
