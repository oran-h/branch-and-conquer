import {
  TILE,
  type Battlefield,
  type BattlefieldSupplySites,
  type ObjectiveSpec,
  type ResourceDeposit,
  type SupplySite,
} from "@bac/shared";
import { tileCenter } from "../coordinates";
import {
  TERRAIN_BRIDGE,
  TERRAIN_FOREST,
  TERRAIN_OPEN,
  TERRAIN_ROCK,
  TERRAIN_WATER,
} from "./terrain";

/** Version of the deterministic procedural map generator. */
export const RANDOM_MAP_VERSION = 1;

export const RANDOM_MAP_WIDTH = 72;
export const RANDOM_MAP_HEIGHT = 48;

export const RANDOM_MAP_HEADQUARTERS = [
  [8, 37],
  [63, 10],
] as const;

export const RANDOM_MAP_RALLY = [
  [12, 36],
  [59, 11],
] as const;

const HOME_DEPOSIT_CANDIDATES = [
  [10, 34],
  [11, 33],
  [7, 33],
  [12, 33],
  [9, 33],
] as const;

const CARDINAL_STEPS = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
] as const;

/**
 * Pure 32-bit integer PRNG (mulberry32). Note that organic curves (lakes,
 * rivers, forest blobs) use `Math.sin`/`Math.cos`/`Math.hypot`, so snapshots
 * serialize the exact generated terrain rather than assuming cross-engine
 * trigonometric bit-identity.
 */
function createRng(seed: number) {
  let state = seed >>> 0;
  const nextUint32 = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
  const next = (): number => nextUint32() / 4294967296;
  const int = (min: number, max: number): number =>
    min + (nextUint32() % (max - min + 1));
  const pick = <T>(items: readonly T[]): T => items[int(0, items.length - 1)]!;
  return { nextUint32, next, int, pick };
}

function isWalkableTile(tile: number): boolean {
  return tile === TERRAIN_OPEN || tile === TERRAIN_BRIDGE;
}

/** Shortest cardinal path on walkable tiles, optionally avoiding blocked mask. */
function shortestPath(
  terrain: readonly number[],
  width: number,
  height: number,
  startX: number,
  startY: number,
  goalX: number,
  goalY: number,
  blocked?: Uint8Array,
): number[] | null {
  const total = width * height;
  const start = startY * width + startX;
  const goal = goalY * width + goalX;
  if (
    !isWalkableTile(terrain[start] ?? -1) ||
    !isWalkableTile(terrain[goal] ?? -1)
  )
    return null;
  if (blocked && (blocked[start] || blocked[goal])) return null;
  const parent = new Int32Array(total).fill(-1);
  const queue = new Int32Array(total);
  let read = 0,
    write = 1;
  queue[0] = start;
  parent[start] = start;
  while (read < write) {
    const current = queue[read++]!;
    if (current === goal) {
      const path: number[] = [];
      let node = goal;
      while (node !== start) {
        path.push(node);
        node = parent[node]!;
      }
      path.push(start);
      path.reverse();
      return path;
    }
    const x = current % width;
    const y = Math.floor(current / width);
    for (const [dx, dy] of CARDINAL_STEPS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const next = ny * width + nx;
      if (parent[next] !== -1) continue;
      if (!isWalkableTile(terrain[next]!)) continue;
      if (blocked && blocked[next]) continue;
      parent[next] = current;
      queue[write++] = next;
    }
  }
  return null;
}

/**
 * Checks whether a generated battlefield meets every symmetry, clearance,
 * deposit reachability, and two-separate-routes invariant.
 */
export function verifyRandomBattlefield(map: Battlefield): {
  ok: boolean;
  reason?: string;
  primaryRouteLength?: number;
  alternateRouteLength?: number;
} {
  const { width, height, terrain, deposits } = map;
  if (width !== RANDOM_MAP_WIDTH || height !== RANDOM_MAP_HEIGHT)
    return { ok: false, reason: "Unexpected map dimensions" };
  if (terrain.length !== width * height)
    return { ok: false, reason: "Invalid terrain length" };

  // 1. Exact 180-degree rotational symmetry of terrain
  for (let i = 0; i < terrain.length; i++) {
    if (terrain[i] !== terrain[terrain.length - 1 - i])
      return { ok: false, reason: "Terrain is not rotationally symmetric" };
  }

  // 2. HQ footprints + clearance ring, starting units, and rally tiles are open
  for (const owner of [0, 1] as const) {
    const [hx, hy] = RANDOM_MAP_HEADQUARTERS[owner];
    const [rx, ry] = RANDOM_MAP_RALLY[owner];
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (terrain[(hy + dy) * width + (hx + dx)] !== TERRAIN_OPEN)
          return { ok: false, reason: "Headquarters exit area is blocked" };
      }
    }
    const harvesterX = hx + (owner === 0 ? 2 : -2);
    const harvesterY = owner === 0 ? hy - 2 : hy + 2;
    if (terrain[harvesterY * width + harvesterX] !== TERRAIN_OPEN)
      return { ok: false, reason: "Starting Harvester tile is blocked" };
    for (let i = 0; i < 3; i++) {
      const sx = hx + (owner === 0 ? 3 : -3);
      const sy = hy - 1 + i;
      if (terrain[sy * width + sx] !== TERRAIN_OPEN)
        return { ok: false, reason: "Starting Sentinel tile is blocked" };
    }
    if (terrain[ry * width + rx] !== TERRAIN_OPEN)
      return { ok: false, reason: "Rally tile is blocked" };
  }

  // 3. Symmetric deposit pairs, on open ground, reachable from both rallies
  if (deposits.length !== 8)
    return { ok: false, reason: "Expected 8 symmetric crystal deposits" };
  for (let i = 0; i < deposits.length; i += 2) {
    const a = deposits[i]!;
    const b = deposits[i + 1]!;
    const ax = Math.floor(a.x / TILE);
    const ay = Math.floor(a.y / TILE);
    const bx = Math.floor(b.x / TILE);
    const by = Math.floor(b.y / TILE);
    if (
      bx !== width - 1 - ax ||
      by !== height - 1 - ay ||
      a.amount !== b.amount ||
      (a.tier ?? "standard") !== (b.tier ?? "standard")
    )
      return { ok: false, reason: "Deposits are not mirrored pairs" };
    for (const [dx, dy] of [
      [ax, ay],
      [bx, by],
    ] as const) {
      if (terrain[dy * width + dx] !== TERRAIN_OPEN)
        return { ok: false, reason: "Deposit is not on open ground" };
    }
  }

  const [blueRallyX, blueRallyY] = RANDOM_MAP_RALLY[0];
  const [redRallyX, redRallyY] = RANDOM_MAP_RALLY[1];

  // Check reachability of all deposits from Blue rally (symmetry covers Red)
  const reachMap = new Uint8Array(width * height);
  const q = new Int32Array(width * height);
  let r = 0,
    w = 1;
  const rallyIdx = blueRallyY * width + blueRallyX;
  q[0] = rallyIdx;
  reachMap[rallyIdx] = 1;
  while (r < w) {
    const cur = q[r++]!;
    const cx = cur % width;
    const cy = Math.floor(cur / width);
    for (const [dx, dy] of CARDINAL_STEPS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const ni = ny * width + nx;
      if (reachMap[ni] || !isWalkableTile(terrain[ni]!)) continue;
      reachMap[ni] = 1;
      q[w++] = ni;
    }
  }
  for (const dep of deposits) {
    const tx = Math.floor(dep.x / TILE);
    const ty = Math.floor(dep.y / TILE);
    if (!reachMap[ty * width + tx])
      return { ok: false, reason: `Deposit ${dep.id} is unreachable` };
  }

  // 4. Two meaningfully separate routes between bases:
  // Block a 9-tile-wide corridor (Chebyshev radius 4) around the central
  // portion of the shortest route (outside the base plateaus) and require
  // a completely distinct alternate route to remain open.
  const primary = shortestPath(
    terrain,
    width,
    height,
    blueRallyX,
    blueRallyY,
    redRallyX,
    redRallyY,
  );
  if (!primary) return { ok: false, reason: "No route between headquarters" };

  const corridorBlocked = new Uint8Array(width * height);
  const [bhx, bhy] = RANDOM_MAP_HEADQUARTERS[0];
  const [rhx, rhy] = RANDOM_MAP_HEADQUARTERS[1];
  const nearBase = (tx: number, ty: number) =>
    Math.hypot(tx - bhx, ty - bhy) <= 9 || Math.hypot(tx - rhx, ty - rhy) <= 9;

  const startIdx = Math.floor(primary.length * 0.25);
  const endIdx = Math.ceil(primary.length * 0.75);
  for (let i = startIdx; i < endIdx; i++) {
    const node = primary[i]!;
    const px = node % width;
    const py = Math.floor(node / width);
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const nx = px + dx;
        const ny = py + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        if (nearBase(nx, ny)) continue;
        corridorBlocked[ny * width + nx] = 1;
      }
    }
  }

  const alternate = shortestPath(
    terrain,
    width,
    height,
    blueRallyX,
    blueRallyY,
    redRallyX,
    redRallyY,
    corridorBlocked,
  );
  if (!alternate)
    return {
      ok: false,
      reason: "Map lacks two meaningfully separate routes between bases",
    };

  // 5. Ensure at least 10 valid 3x3-open reachable mirrored supply-drop sites
  // exist in the central band (columns 20..51, >= 18 Chebyshev tiles from both
  // HQs, >= 2 rows from edges, > 2 tiles from deposits).
  const supplySites = buildRandomSupplySites(map, reachMap);
  if (supplySites.region.length < 10)
    return { ok: false, reason: "Map lacks enough open mid-map supply sites" };

  return {
    ok: true,
    primaryRouteLength: primary.length - 1,
    alternateRouteLength: alternate.length - 1,
  };
}

function pickRandomSupplyCentre(
  width: number,
  height: number,
  region: readonly Readonly<SupplySite>[],
): SupplySite {
  const midX = (width - 1) / 2;
  const midY = (height - 1) / 2;
  let centre = region[0]!;
  let bestDistSq = (centre.tileX - midX) ** 2 + (centre.tileY - midY) ** 2;
  for (const tile of region) {
    const distSq = (tile.tileX - midX) ** 2 + (tile.tileY - midY) ** 2;
    if (
      distSq < bestDistSq ||
      (distSq === bestDistSq &&
        (tile.tileY < centre.tileY ||
          (tile.tileY === centre.tileY && tile.tileX < centre.tileX)))
    ) {
      bestDistSq = distSq;
      centre = tile;
    }
  }
  return { tileX: centre.tileX, tileY: centre.tileY };
}

function buildRandomSupplySites(
  map: Battlefield,
  reachMap?: Uint8Array,
): BattlefieldSupplySites {
  const { width, height, terrain, deposits } = map;
  let reachable = reachMap;
  if (!reachable) {
    const [blueRallyX, blueRallyY] = RANDOM_MAP_RALLY[0];
    reachable = new Uint8Array(width * height);
    const q = new Int32Array(width * height);
    let r = 0;
    let w = 1;
    const startIdx = blueRallyY * width + blueRallyX;
    q[0] = startIdx;
    reachable[startIdx] = 1;
    while (r < w) {
      const cur = q[r++]!;
      const cx = cur % width;
      const cy = Math.floor(cur / width);
      for (const [dx, dy] of CARDINAL_STEPS) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const ni = ny * width + nx;
        if (reachable[ni] || !isWalkableTile(terrain[ni]!)) continue;
        reachable[ni] = 1;
        q[w++] = ni;
      }
    }
  }

  const [bhx, bhy] = RANDOM_MAP_HEADQUARTERS[0];
  const [rhx, rhy] = RANDOM_MAP_HEADQUARTERS[1];
  const depTiles = deposits.map((d) => ({
    x: Math.floor(d.x / TILE),
    y: Math.floor(d.y / TILE),
  }));
  const region: SupplySite[] = [];
  for (let tileY = 2; tileY <= height - 3; tileY++) {
    for (let tileX = 20; tileX <= 51; tileX++) {
      if (!reachable[tileY * width + tileX]) continue;
      let clear3x3 = true;
      for (let dy = -1; dy <= 1 && clear3x3; dy++) {
        for (let dx = -1; dx <= 1 && clear3x3; dx++) {
          clear3x3 =
            terrain[(tileY + dy) * width + (tileX + dx)] === TERRAIN_OPEN;
        }
      }
      if (!clear3x3) continue;
      if (
        Math.max(Math.abs(tileX - bhx), Math.abs(tileY - bhy)) < 18 ||
        Math.max(Math.abs(tileX - rhx), Math.abs(tileY - rhy)) < 18
      )
        continue;
      if (
        depTiles.some(
          (d) => Math.max(Math.abs(d.x - tileX), Math.abs(d.y - tileY)) <= 2,
        )
      )
        continue;
      region.push({ tileX, tileY });
    }
  }
  const centre =
    region.length > 0
      ? pickRandomSupplyCentre(width, height, region)
      : { tileX: 36, tileY: 23 };
  return { centre, region };
}

function generateAttempt(seed: number, attempt: number): Battlefield {
  const width = RANDOM_MAP_WIDTH;
  const height = RANDOM_MAP_HEIGHT;
  const terrain = Array<number>(width * height).fill(TERRAIN_OPEN);

  const mixedSeed =
    (Math.imul((seed >>> 0) ^ 0x9e3779b9, 0x85ebca6b) +
      Math.imul(attempt + 1, 0xc2b2ae35)) >>>
    0;
  const rng = createRng(mixedSeed);

  const inBounds = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < width && y < height;

  const set = (x: number, y: number, kind: number) => {
    if (inBounds(x, y)) terrain[y * width + x] = kind;
  };

  const setSymmetric = (x: number, y: number, kind: number) => {
    set(x, y, kind);
    set(width - 1 - x, height - 1 - y, kind);
  };

  const paintDiskSymmetric = (
    cx: number,
    cy: number,
    radius: number,
    kind: number,
    onlyOnOpen = false,
  ) => {
    const r = Math.ceil(radius);
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > radius * radius) continue;
        const x = Math.round(cx + dx);
        const y = Math.round(cy + dy);
        if (!inBounds(x, y)) continue;
        if (onlyOnOpen && terrain[y * width + x] !== TERRAIN_OPEN) continue;
        setSymmetric(x, y, kind);
      }
    }
  };

  const paintRidge = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    radius: number,
    kind = TERRAIN_ROCK,
    onlyOnOpen = true,
  ) => {
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      paintDiskSymmetric(
        x0 + (x1 - x0) * t,
        y0 + (y1 - y0) * t,
        radius,
        kind,
        onlyOnOpen,
      );
    }
  };

  const paintForestBlob = (cx: number, cy: number, rx: number, ry: number) => {
    const ix = Math.ceil(rx);
    const iy = Math.ceil(ry);
    const phaseA = rng.next() * Math.PI * 2;
    const phaseB = rng.next() * Math.PI * 2;
    for (let dy = -iy; dy <= iy; dy++) {
      for (let dx = -ix; dx <= ix; dx++) {
        const norm = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry);
        const ripple =
          Math.sin((cx + dx) * 1.5 + (cy + dy) * 2.1 + phaseA) * 0.14 +
          Math.cos((cx + dx) * 0.8 - (cy + dy) * 1.3 + phaseB) * 0.08;
        if (norm > 1.0 + ripple) continue;
        const x = Math.round(cx + dx);
        const y = Math.round(cy + dy);
        if (!inBounds(x, y)) continue;
        if (terrain[y * width + x] !== TERRAIN_OPEN) continue;
        setSymmetric(x, y, TERRAIN_FOREST);
      }
    }
  };

  const bridgeBandY = (yCenter: number, halfWidth: number) => {
    for (let y = yCenter - halfWidth; y <= yCenter + halfWidth; y++) {
      for (let x = 2; x < width - 2; x++) {
        if (inBounds(x, y) && terrain[y * width + x] === TERRAIN_WATER) {
          setSymmetric(x, y, TERRAIN_BRIDGE);
        }
      }
    }
  };

  const clearPassSymmetric = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    radius: number,
  ) => {
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const cx = x0 + (x1 - x0) * t;
      const cy = y0 + (y1 - y0) * t;
      const r = Math.ceil(radius);
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (dx * dx + dy * dy > radius * radius) continue;
          const x = Math.round(cx + dx);
          const y = Math.round(cy + dy);
          if (!inBounds(x, y)) continue;
          if (terrain[y * width + x] !== TERRAIN_WATER)
            setSymmetric(x, y, TERRAIN_OPEN);
        }
      }
    }
  };

  const midX = (width - 1) / 2;
  const midY = (height - 1) / 2;
  const archetype = rng.int(0, 3);

  // Macro terrain layout by archetype (strictly 180-degree symmetric)
  if (archetype === 0) {
    // Archetype 0: Sinuous river with optional mid-island & 3 widely separated bridges
    const slope = 0.25 + rng.next() * 0.55;
    const waveAmp = 1.6 + rng.next() * 3.0;
    const waveFreq = 1.1 + rng.next() * 1.1;
    const riverHalf = 1.4 + rng.next() * 0.7;
    const hasIsland = rng.int(0, 1) === 1;
    const islandInner = 4.6 + rng.next() * 1.4;
    const islandOuter = islandInner + 2.4 + rng.next() * 0.8;

    for (let y = 0; y < height; y++) {
      const v = y - midY;
      const riverCenterX =
        midX + slope * v + Math.sin((v / midY) * Math.PI * waveFreq) * waveAmp;
      for (let x = 0; x < width; x++) {
        if (hasIsland) {
          const rIsland = Math.hypot((x - midX) / 1.15, y - midY);
          if (rIsland > islandInner && rIsland <= islandOuter) {
            setSymmetric(x, y, TERRAIN_WATER);
            continue;
          }
          if (rIsland <= islandInner) continue;
        }
        if (Math.abs(x - riverCenterX) <= riverHalf) {
          setSymmetric(x, y, TERRAIN_WATER);
        }
      }
    }

    // 3 widely separated bridges: north flank, center, south flank (via symmetry)
    const flankY = rng.int(6, 11);
    bridgeBandY(flankY, 1); // bridges both y ~ flankY (north) and y ~ 47-flankY (south)
    if (rng.int(0, 1) === 1 || hasIsland) {
      bridgeBandY(Math.floor(midY), 1); // wide center highway crossing
    }
  } else if (archetype === 1) {
    // Archetype 1: Central lake or twin lakes splitting wide north & south corridors
    const twin = rng.int(0, 1) === 1;
    if (twin) {
      const ox = rng.int(6, 11);
      const oy = rng.int(2, 6) * (rng.int(0, 1) === 0 ? 1 : -1);
      const rx = 5.0 + rng.next() * 2.5;
      const ry = 4.5 + rng.next() * 2.5;
      for (let y = 3; y < height - 3; y++) {
        for (let x = 14; x < width - 14; x++) {
          const d = Math.hypot((x - (midX - ox)) / rx, (y - (midY + oy)) / ry);
          if (d <= 1) setSymmetric(x, y, TERRAIN_WATER);
        }
      }
    } else {
      const rx = 8.0 + rng.next() * 3.5;
      const ry = 6.5 + rng.next() * 3.0;
      const tilt = (rng.next() - 0.5) * 0.45;
      for (let y = 4; y < height - 4; y++) {
        for (let x = 14; x < width - 14; x++) {
          const dx = x - midX;
          const dy = y - midY;
          const u = dx + dy * tilt;
          const v = dy - dx * tilt;
          if (Math.hypot(u / rx, v / ry) <= 1) {
            setSymmetric(x, y, TERRAIN_WATER);
          }
        }
      }
    }
    // Flanking rock cliffs framing the north & south approaches
    paintRidge(
      rng.int(17, 23),
      rng.int(17, 22),
      rng.int(22, 27),
      rng.int(25, 30),
      1.35,
    );
  } else if (archetype === 2) {
    // Archetype 2: Diagonal mountain spine with 3 wide separated passes + flank lakes
    const slope = 0.25 + rng.next() * 0.5;
    const waveAmp = 1.5 + rng.next() * 2.5;
    const ridgeHalf = 1.6 + rng.next() * 0.8;
    for (let y = 0; y < height; y++) {
      const v = y - midY;
      const ridgeX =
        midX + slope * v + Math.sin((v / midY) * Math.PI * 1.4) * waveAmp;
      for (let x = 0; x < width; x++) {
        if (Math.abs(x - ridgeX) <= ridgeHalf) {
          setSymmetric(x, y, TERRAIN_ROCK);
        }
      }
    }
    // Carve 3 separated passes (north, center, south via symmetry)
    const flankPassY = rng.int(6, 10);
    clearPassSymmetric(16, flankPassY, width - 17, flankPassY, 2.3);
    clearPassSymmetric(22, midY, width - 23, midY, 2.6);

    // Symmetric flank ponds off the pass lines
    paintDiskSymmetric(
      rng.int(17, 24),
      rng.int(34, 41),
      2.6 + rng.next() * 1.3,
      TERRAIN_WATER,
      true,
    );
  } else {
    // Archetype 3: Flanking canals with bridges + open contested center with rock bastions
    const canalY = rng.int(14, 19);
    const canalEndX = rng.int(18, 24);
    for (let x = 3; x <= canalEndX; x++) {
      setSymmetric(x, canalY, TERRAIN_WATER);
      setSymmetric(x, canalY + 1, TERRAIN_WATER);
    }
    paintDiskSymmetric(canalEndX, canalY + 0.5, 2.4, TERRAIN_WATER);
    // Bridge across the flanking canal
    const canalBridgeX = rng.int(9, Math.min(14, canalEndX - 3));
    for (let bx = canalBridgeX; bx <= canalBridgeX + 2; bx++) {
      setSymmetric(bx, canalY, TERRAIN_BRIDGE);
      setSymmetric(bx, canalY + 1, TERRAIN_BRIDGE);
    }
    // Symmetric central ponds flanking a wide open center lane
    paintDiskSymmetric(
      midX - rng.int(5, 9),
      midY - rng.int(8, 12),
      3.0 + rng.next() * 1.4,
      TERRAIN_WATER,
      true,
    );
    // Twin central bastion outcrops
    const ox = rng.int(3, 6);
    const oy = rng.int(2, 5);
    paintDiskSymmetric(midX - ox, midY - oy, 1.45, TERRAIN_ROCK, true);
  }

  // Secondary tactical rock ridges (kept away from map borders & bases)
  const ridgeCount = rng.int(3, 5);
  for (let i = 0; i < ridgeCount; i++) {
    const x0 = rng.int(15, 31);
    const y0 = rng.int(5, 42);
    const len = rng.int(4, 8);
    const angle = rng.next() * Math.PI * 2;
    const x1 = Math.max(
      14,
      Math.min(34, Math.round(x0 + Math.cos(angle) * len)),
    );
    const y1 = Math.max(
      4,
      Math.min(43, Math.round(y0 + Math.sin(angle) * len)),
    );
    paintRidge(x0, y0, x1, y1, 1.15 + rng.next() * 0.35);
  }

  // Organic forest groves for flanking cover and visual readability
  const forestCount = rng.int(4, 6);
  for (let i = 0; i < forestCount; i++) {
    const fx = rng.int(4, 34);
    const fy = rng.int(4, 43);
    paintForestBlob(fx, fy, 2.4 + rng.next() * 1.8, 2.0 + rng.next() * 1.4);
  }

  // Protect generous symmetric HQ plateaus (footprints, exits, spawns, rally, initial build room)
  const clearZoneSymmetric = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
  ) => {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (inBounds(x, y)) setSymmetric(x, y, TERRAIN_OPEN);
      }
    }
  };
  clearZoneSymmetric(4, 33, 14, 43);

  // Pick 4 mirrored pairs of crystal deposits (8 total)
  const isCleanDepositSite = (
    tx: number,
    ty: number,
    placed: readonly { x: number; y: number }[],
    minDist: number,
  ): boolean => {
    if (tx < 3 || ty < 3 || tx >= width - 3 || ty >= height - 3) return false;
    if (terrain[ty * width + tx] !== TERRAIN_OPEN) return false;
    // Never place on HQ footprint/clearance, starting units, or rally
    const [bhx, bhy] = RANDOM_MAP_HEADQUARTERS[0];
    const [rhx, rhy] = RANDOM_MAP_HEADQUARTERS[1];
    if (
      Math.max(Math.abs(tx - bhx), Math.abs(ty - bhy)) <= 2 ||
      Math.max(Math.abs(tx - rhx), Math.abs(ty - rhy)) <= 2
    )
      return false;
    if (
      (tx === 10 && ty === 35) ||
      (tx === 11 && ty >= 36 && ty <= 38) ||
      (tx === 12 && ty === 36)
    )
      return false;
    // Mirror must not collide with itself
    const mx = width - 1 - tx;
    const my = height - 1 - ty;
    if (Math.hypot(tx - mx, ty - my) < 6) return false;
    for (const p of placed) {
      if (Math.hypot(tx - p.x, ty - p.y) < minDist) return false;
      if (Math.hypot(mx - p.x, my - p.y) < minDist) return false;
    }
    return true;
  };

  const placedTiles: { x: number; y: number }[] = [];
  const deposits: ResourceDeposit[] = [];
  let nextDepId = 1;

  const addDepositPair = (
    tx: number,
    ty: number,
    amount: number,
    tier?: "standard" | "rich",
  ) => {
    const mx = width - 1 - tx;
    const my = height - 1 - ty;
    placedTiles.push({ x: tx, y: ty }, { x: mx, y: my });
    const tierField = tier ? { tier } : {};
    deposits.push(
      { id: nextDepId++, ...tileCenter(tx, ty), amount, ...tierField },
      { id: nextDepId++, ...tileCenter(mx, my), amount, ...tierField },
    );
    // Keep 1-tile apron around each deposit clear of rock/forest (preserve water/bridges)
    for (const [cx, cy] of [
      [tx, ty],
      [mx, my],
    ] as const) {
      set(cx, cy, TERRAIN_OPEN);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (!inBounds(nx, ny)) continue;
          const t = terrain[ny * width + nx];
          if (t === TERRAIN_ROCK || t === TERRAIN_FOREST)
            set(nx, ny, TERRAIN_OPEN);
        }
      }
    }
  };

  const pickSiteInBox = (
    xMin: number,
    xMax: number,
    yMin: number,
    yMax: number,
    fallback: readonly [number, number],
    minDist = 8,
  ): readonly [number, number] => {
    for (let tries = 0; tries < 60; tries++) {
      const tx = rng.int(xMin, xMax);
      const ty = rng.int(yMin, yMax);
      if (isCleanDepositSite(tx, ty, placedTiles, minDist)) return [tx, ty];
    }
    // Deterministic scan for any open tile in the box
    for (let ty = yMin; ty <= yMax; ty++) {
      for (let tx = xMin; tx <= xMax; tx++) {
        if (isCleanDepositSite(tx, ty, placedTiles, minDist)) return [tx, ty];
      }
    }
    // Force fallback open if the box was completely covered by water/rock
    setSymmetric(fallback[0], fallback[1], TERRAIN_OPEN);
    return fallback;
  };

  // Pair 1: Home deposits (9,000) — equal short initial haul for both sides
  const homeChoice = rng.pick(HOME_DEPOSIT_CANDIDATES);
  addDepositPair(homeChoice[0], homeChoice[1], 9000);

  // Pair 2: Contested Mid-Map deposits (10,000, rich tier)
  const midSite = pickSiteInBox(26, 35, 16, 31, [32, 24], 7);
  addDepositPair(midSite[0], midSite[1], 10000, "rich");

  // Pair 3: Natural Expansion deposits (8,500) in NW / SE quadrant
  const expSite = pickSiteInBox(6, 16, 6, 14, [8, 10], 8);
  addDepositPair(expSite[0], expSite[1], 8500);

  // Pair 4: Contested Flank Valley deposits (9,000) in South / North valley
  const flankSite = pickSiteInBox(24, 38, 36, 43, [31, 41], 8);
  addDepositPair(flankSite[0], flankSite[1], 9000);

  return {
    id: "random",
    generatorVersion: RANDOM_MAP_VERSION,
    width,
    height,
    terrain,
    deposits,
  };
}

/**
 * Fallback deterministic corridor carving if every random attempt failed
 * playability verification. Verified with `verifyRandomBattlefield`.
 */
function ensurePlayableFallback(seed: number): Battlefield {
  const map = generateAttempt(seed, 0);
  const { width, height, terrain } = map;
  const setSym = (x: number, y: number, kind: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    terrain[y * width + x] = kind;
    terrain[(height - 1 - y) * width + (width - 1 - x)] = kind;
  };
  // Carve two widely separated symmetric corridors (north row 6..7 and center row 22..25)
  for (let x = 6; x <= width - 7; x++) {
    for (const y of [6, 7, 22, 23, 24, 25]) {
      const t = terrain[y * width + x];
      setSym(x, y, t === TERRAIN_WATER ? TERRAIN_BRIDGE : TERRAIN_OPEN);
    }
  }
  for (let y = 6; y <= 38; y++) {
    for (const x of [11, 12]) {
      const t = terrain[y * width + x];
      setSym(x, y, t === TERRAIN_WATER ? TERRAIN_BRIDGE : TERRAIN_OPEN);
    }
  }
  // Ensure open 3x3 mid-band supply pads exist even on extreme fallback seeds
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      setSym(35 + dx, 14 + dy, TERRAIN_OPEN);
    }
  }
  const check = verifyRandomBattlefield(map);
  if (!check.ok) {
    throw new Error(
      `Random map fallback failed verification for seed ${seed}: ${check.reason ?? "unknown"}`,
    );
  }
  return map;
}

/**
 * Deterministically selects 3 fair, reachable, 180-degree symmetric Strategic
 * Objectives (1 center + 1 mirrored flank pair) from verified `supplySites`.
 * Returns `undefined` (0-objective fallback) if a seed cannot guarantee
 * reachability, symmetry, and minimum separation.
 */
function buildRandomObjectives(
  map: Battlefield,
  sites: BattlefieldSupplySites,
): ObjectiveSpec[] | undefined {
  if (sites.region.length === 0) return undefined;
  const { width, height } = map;
  const siteKey = (x: number, y: number) => `${x},${y}`;
  const validSet = new Set(sites.region.map((s) => siteKey(s.tileX, s.tileY)));
  const center = sites.centre;
  if (!validSet.has(siteKey(center.tileX, center.tileY))) return undefined;

  const [bhx, bhy] = RANDOM_MAP_HEADQUARTERS[0];
  const [rhx, rhy] = RANDOM_MAP_HEADQUARTERS[1];
  const dist = (ax: number, ay: number, bx: number, by: number) =>
    Math.hypot(ax - bx, ay - by);

  // Find mirrored flank candidates >= 14 tiles from center and >= 16 from HQs.
  const candidates = sites.region
    .filter((s) => {
      if (s.tileX >= width / 2) return false;
      const mx = width - 1 - s.tileX;
      const my = height - 1 - s.tileY;
      if (!validSet.has(siteKey(mx, my))) return false;
      if (dist(s.tileX, s.tileY, center.tileX, center.tileY) < 12) return false;
      if (dist(s.tileX, s.tileY, mx, my) < 20) return false;
      if (
        dist(s.tileX, s.tileY, bhx, bhy) < 16 ||
        dist(s.tileX, s.tileY, rhx, rhy) < 16
      )
        return false;
      return true;
    })
    .sort(
      (a, b) => dist(a.tileX, a.tileY, 24, 14) - dist(b.tileX, b.tileY, 24, 14),
    );

  const west = candidates[0];
  if (!west) return undefined;
  const east = {
    tileX: width - 1 - west.tileX,
    tileY: height - 1 - west.tileY,
  };

  return [
    {
      id: "random-west",
      label: "A",
      name: "West Sector Outpost",
      type: "outpost",
      tileX: west.tileX,
      tileY: west.tileY,
      ...tileCenter(west.tileX, west.tileY),
      captureRadiusTiles: 3,
      buildPrivilege: "defensive",
      buildRadiusTiles: 4,
    },
    {
      id: "random-center",
      label: "B",
      name: "Central Crossroads",
      type: "crossing",
      tileX: center.tileX,
      tileY: center.tileY,
      ...tileCenter(center.tileX, center.tileY),
      captureRadiusTiles: 4,
      buildPrivilege: "forward",
      buildRadiusTiles: 5,
    },
    {
      id: "random-east",
      label: "C",
      name: "East Sector Outpost",
      type: "outpost",
      tileX: east.tileX,
      tileY: east.tileY,
      ...tileCenter(east.tileX, east.tileY),
      captureRadiusTiles: 3,
      buildPrivilege: "defensive",
      buildRadiusTiles: 4,
    },
  ];
}

/**
 * Generates a deterministic, 180-degree rotationally symmetric 72x48 battlefield
 * in the Verdant meadow biome from an integer seed.
 */
export function createRandomBattlefield(seed = 2026): Battlefield {
  const normalized = seed >>> 0;
  for (let attempt = 0; attempt < 16; attempt++) {
    const candidate = generateAttempt(normalized, attempt);
    if (verifyRandomBattlefield(candidate).ok) {
      candidate.supplySites = buildRandomSupplySites(candidate);
      const objectives = buildRandomObjectives(
        candidate,
        candidate.supplySites,
      );
      if (objectives) candidate.objectives = objectives;
      return candidate;
    }
  }
  const fallback = ensurePlayableFallback(normalized);
  fallback.supplySites = buildRandomSupplySites(fallback);
  const objectives = buildRandomObjectives(fallback, fallback.supplySites);
  if (objectives) fallback.objectives = objectives;
  return fallback;
}
