import type { Battlefield } from "@bac/shared";
import { tileCenter } from "../coordinates";

export const TERRAIN_OPEN = 0;
export const TERRAIN_ROCK = 1;
export const TERRAIN_WATER = 2;
export const TERRAIN_BRIDGE = 3;
export const TERRAIN_FOREST = 4;

/**
 * Fixed competitive 72x48 Red Alert-inspired battlefield:
 * diagonal fortified bases, a sinuous split river around a fortified Central
 * Island, 6 strategic bridges, reservoirs/canals, continuous mountain ridges
 * creating chokepoints, dense forest flanks, and 8 crystal deposits.
 */
export function createBattlefield(): Battlefield {
  const width = 72,
    height = 48;
  const terrain = Array<number>(width * height).fill(TERRAIN_OPEN);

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
        const x = Math.round(cx + dx),
          y = Math.round(cy + dy);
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
  ) => {
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      paintDiskSymmetric(
        x0 + (x1 - x0) * t,
        y0 + (y1 - y0) * t,
        radius,
        TERRAIN_ROCK,
        true,
      );
    }
  };

  const paintForestBlob = (cx: number, cy: number, rx: number, ry: number) => {
    const ix = Math.ceil(rx),
      iy = Math.ceil(ry);
    for (let dy = -iy; dy <= iy; dy++) {
      for (let dx = -ix; dx <= ix; dx++) {
        const norm = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry);
        // Deterministic ragged edge + tiny natural clearing pockets for organic woods
        const ripple =
          Math.sin((cx + dx) * 1.7 + (cy + dy) * 2.3) * 0.14 +
          Math.cos((cx + dx) * 0.9 - (cy + dy) * 1.4) * 0.08;
        if (norm > 1.0 + ripple) continue;
        const x = Math.round(cx + dx),
          y = Math.round(cy + dy);
        if (!inBounds(x, y)) continue;
        if (terrain[y * width + x] !== TERRAIN_OPEN) continue;
        setSymmetric(x, y, TERRAIN_FOREST);
      }
    }
  };

  // 1. Sinuous main river dividing SW (Blue) and NE (Red), splitting around the Central Island
  const midX = (width - 1) / 2,
    midY = (height - 1) / 2;
  for (let y = 0; y < height; y++) {
    const v = y - midY;
    const riverCenterX =
      midX + 0.62 * v + Math.sin((v / midY) * Math.PI * 1.65) * 2.6;
    for (let x = 0; x < width; x++) {
      const dxIsland = (x - midX) / 1.18;
      const dyIsland = y - midY;
      const rIsland = Math.hypot(dxIsland, dyIsland);
      if (rIsland > 5.8 && rIsland <= 8.6) {
        set(x, y, TERRAIN_WATER);
      } else if (rIsland > 8.6 && Math.abs(x - riverCenterX) <= 1.35) {
        set(x, y, TERRAIN_WATER);
      }
    }
  }

  // 2. Natural expansion reservoirs & flanking canals (auto-mirrored)
  paintDiskSymmetric(15, 16, 2.4, TERRAIN_WATER);
  for (let x = 5; x <= 18; x++) {
    setSymmetric(x, 16, TERRAIN_WATER);
    setSymmetric(x, 17, TERRAIN_WATER);
  }

  // 3. Six strategic bridges:
  //    - 2 heavy central highway bridges connecting into the Mid Island
  //    - 2 flank river bridges (North & South valleys)
  //    - 2 canal bridges linking bases to their natural expansions
  const bridgeRect = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++)
        if (inBounds(x, y) && terrain[y * width + x] === TERRAIN_WATER)
          setSymmetric(x, y, TERRAIN_BRIDGE);
  };
  // West & East Mid-Island main highway bridges (3 tiles wide for armored columns)
  bridgeRect(24, 23, 31, 25);
  // North & South flank river bridges (2 tiles wide)
  bridgeRect(21, 7, 29, 8);
  // NW & SE natural-expansion canal bridges (2 tiles wide)
  bridgeRect(10, 15, 11, 18);

  // 4. Continuous mountain/cliff ridges shaping chokepoints, passes, and protected valleys
  // NW outer alpine border
  paintRidge(1, 3, 12, 3, 1.35);
  paintRidge(1, 4, 2, 12, 1.35);
  // Blue base north shield ridge (leaves wide east exit + west pass to expansion)
  paintRidge(3, 25, 11, 27, 1.25);
  // South valley mountain spine framing the contested South Valley crossing
  paintRidge(15, 43, 24, 41, 1.35);
  // Central highland bluff north of the West Mid-Island Bridge highway
  paintRidge(18, 21, 23, 20, 1.2);
  // South-central canyon ridge separating mid-south approach from the main highway
  paintRidge(22, 31, 27, 33, 1.2);
  // Mid Island twin bastion outcrops (tactical cover without blocking bridges/crystals)
  setSymmetric(33, 21, TERRAIN_ROCK);
  setSymmetric(34, 21, TERRAIN_ROCK);
  setSymmetric(33, 22, TERRAIN_ROCK);

  // 5. Dense organic forest groves along flanks, base outskirts, and river bends
  paintForestBlob(6, 20, 3.6, 2.8); // NW Timberland guarding expansion approach
  paintForestBlob(16, 7, 3.4, 2.5); // North Flank woods before North Bridge
  paintForestBlob(2, 35, 2.3, 4.0); // West alpine forest behind Blue HQ
  paintForestBlob(22, 28, 2.8, 2.2); // Bank woods south of West Main Bridge
  paintForestBlob(31, 12, 2.8, 2.3); // Northeast riverbank grove across North Bridge
  paintForestBlob(4, 43, 2.5, 2.0); // Southwest corner pines
  // Mid Island oasis pines
  setSymmetric(34, 19, TERRAIN_FOREST);
  setSymmetric(35, 19, TERRAIN_FOREST);
  setSymmetric(36, 19, TERRAIN_FOREST);

  // 6. Deposits + safety apron cleanup so HQs, spawns, bridge approaches, and crystals stay clear
  const deposits = [
    { id: 1, ...tileCenter(10, 34), amount: 9000 }, // Blue Home Deposit
    { id: 2, ...tileCenter(61, 13), amount: 9000 }, // Red Home Deposit
    { id: 3, ...tileCenter(32, 24), amount: 10000 }, // Mid Island West Rich Crystal
    { id: 4, ...tileCenter(39, 23), amount: 10000 }, // Mid Island East Rich Crystal
    { id: 5, ...tileCenter(8, 10), amount: 8500 }, // Blue Natural Expansion
    { id: 6, ...tileCenter(63, 37), amount: 8500 }, // Red Natural Expansion
    { id: 7, ...tileCenter(31, 41), amount: 9000 }, // South Contested Valley
    { id: 8, ...tileCenter(40, 6), amount: 9000 }, // North Contested Valley
  ];

  // Ensure HQ build plateaus & spawn pads stay flat and buildable
  const clearZone = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++)
        if (inBounds(x, y)) setSymmetric(x, y, TERRAIN_OPEN);
  };
  clearZone(6, 33, 14, 41);

  // Keep 1-tile apron around each crystal deposit clear (never overwrite bridges or water unnecessarily)
  for (const dep of deposits) {
    const cx = Math.floor(dep.x / 1000),
      cy = Math.floor(dep.y / 1000);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const x = cx + dx,
          y = cy + dy;
        if (
          inBounds(x, y) &&
          (terrain[y * width + x] === TERRAIN_ROCK ||
            terrain[y * width + x] === TERRAIN_FOREST)
        )
          set(x, y, TERRAIN_OPEN);
      }
  }

  return {
    width,
    height,
    terrain,
    deposits,
  };
}
