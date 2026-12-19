import {
  TERRAIN_RAMP,
  TERRAIN_SPARSE_FOREST,
  TERRAIN_MUD,
  ELEVATION_HIGH_GROUND,
  ELEVATION_PLAIN,
  ELEVATION_VALLEY,
  VANTAGE_AURA_RADIUS,
  type Battlefield,
  type ObjectiveSpec,
  type VantagePoint,
} from "@bac/shared";
import { tileCenter } from "../coordinates";

import {
  TERRAIN_OPEN,
  TERRAIN_ROCK,
  TERRAIN_WATER,
  TERRAIN_BRIDGE,
  TERRAIN_FOREST,
} from "./terrain";

export {
  TERRAIN_RAMP,
  ELEVATION_VALLEY,
  ELEVATION_PLAIN,
  ELEVATION_HIGH_GROUND,
};

/**
 * Fixed competitive 72x48 Red Alert-inspired battlefield:
 * diagonal fortified bases, a sinuous split river around a fortified Central
 * Island, 6 strategic bridges, reservoirs/canals, continuous mountain ridges
 * creating chokepoints, dense forest flanks, 8 crystal deposits, and tactical
 * topography (elevated overlook plateaus, sunken crystal valleys, ramp spurs,
 * and 6 capturable vantage outposts).
 */
export function createBattlefield(
  withTopography = true,
  withChannels = true,
): Battlefield {
  const width = 72,
    height = 48;
  const terrain = Array<number>(width * height).fill(TERRAIN_OPEN);
  const elevation = Array<number>(width * height).fill(ELEVATION_PLAIN);

  const inBounds = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < width && y < height;

  const set = (x: number, y: number, kind: number) => {
    if (inBounds(x, y)) terrain[y * width + x] = kind;
  };

  const setSymmetric = (x: number, y: number, kind: number) => {
    set(x, y, kind);
    set(width - 1 - x, height - 1 - y, kind);
  };

  const setElevation = (x: number, y: number, level: number) => {
    if (inBounds(x, y)) elevation[y * width + x] = level;
  };

  const setElevationSymmetric = (x: number, y: number, level: number) => {
    setElevation(x, y, level);
    setElevation(width - 1 - x, height - 1 - y, level);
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

  // 2. Natural expansion reservoirs & flanking canals extending continuously to map borders (auto-mirrored)
  paintDiskSymmetric(15, 16, 2.4, TERRAIN_WATER);
  for (let x = 0; x <= 18; x++) {
    setSymmetric(x, 16, TERRAIN_WATER);
    setSymmetric(x, 17, TERRAIN_WATER);
  }

  // Channels join each canal to the main river, so all the water of the map is
  // one network: ships (#312) can sail from either base's canal to the river
  // and to the other base's canal. A bridge over each channel (below) keeps the
  // ground route open.
  if (withChannels)
    for (let x = 19; x <= 26; x++) {
      setSymmetric(x, 16, TERRAIN_WATER);
      setSymmetric(x, 17, TERRAIN_WATER);
    }

  // 3. Seven strategic bridges:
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
  // NW & SE channel bridges between the canals and the river (2 tiles wide)
  if (withChannels) bridgeRect(22, 16, 23, 17);

  // 4. Continuous mountain/cliff ridges shaping chokepoints, passes, and protected valleys
  // NW outer alpine border
  paintRidge(1, 3, 12, 3, 1.35);
  paintRidge(1, 4, 2, 12, 1.35);
  // Blue base north shield ridge (leaves wide east exit + west pass to expansion)
  paintRidge(3, 25, 11, 27, 1.25);
  // South valley mountain spine framing the contested South Valley crossing
  paintRidge(15, 43, 24, 41, 1.35);
  // South-central canyon ridge separating mid-south approach from the main highway
  if (withTopography) {
    paintRidge(21, 30, 26, 31, 1.2);
  } else {
    // Original obstacles determine the landing sites in pre-topography saves.
    paintRidge(18, 21, 23, 20, 1.2);
    paintRidge(22, 31, 27, 33, 1.2);
    setSymmetric(33, 21, TERRAIN_ROCK);
    setSymmetric(34, 21, TERRAIN_ROCK);
    setSymmetric(33, 22, TERRAIN_ROCK);
  }

  // 5. Dense organic forest groves along flanks, base outskirts, and river bends
  paintForestBlob(6, 21, 3.4, 2.5); // NW Timberland guarding expansion approach (keeps 2-tile canal bank open for Ports)
  paintForestBlob(16, 7, 3.4, 2.5); // North Flank woods before North Bridge
  paintForestBlob(2, 35, 2.3, 4.0); // West alpine forest behind Blue HQ
  paintForestBlob(22, 28, 2.8, 2.2); // Bank woods south of West Main Bridge
  paintForestBlob(31, 12, 2.8, 2.3); // Northeast riverbank grove across North Bridge
  paintForestBlob(4, 43, 2.5, 2.0); // Southwest corner pines
  // Mid Island oasis pines
  setSymmetric(34, 19, TERRAIN_FOREST);
  setSymmetric(35, 19, TERRAIN_FOREST);
  setSymmetric(36, 19, TERRAIN_FOREST);

  // Slow terrain borders the flanking woods and canal without opening the dense groves.
  for (const [cx, cy, kind] of [
    [13, 18, TERRAIN_SPARSE_FOREST],
    [14, 11, TERRAIN_SPARSE_FOREST],
    [15, 25, TERRAIN_MUD],
  ] as const) {
    for (let y = cy - 1; y <= cy + 1; y++)
      for (let x = cx - 1; x <= cx + 1; x++)
        if (
          terrain[y * width + x] === TERRAIN_OPEN &&
          terrain[(height - 1 - y) * width + width - 1 - x] === TERRAIN_OPEN
        )
          setSymmetric(x, y, kind);
  }

  // 6. Deposits + safety apron cleanup so HQs, spawns, bridge approaches, and crystals stay clear
  const deposits = [
    { id: 1, ...tileCenter(10, 34), amount: 9000 }, // Blue Home Deposit
    { id: 2, ...tileCenter(61, 13), amount: 9000 }, // Red Home Deposit
    { id: 3, ...tileCenter(32, 24), amount: 10000, tier: "rich" as const }, // Mid Island West Rich Crystal
    { id: 4, ...tileCenter(39, 23), amount: 10000, tier: "rich" as const }, // Mid Island East Rich Crystal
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

  if (!withTopography) return { width, height, terrain, deposits };

  // 7. Tactical Topography: Elevated hill plateaus (+1), sunken crystal valleys (-1),
  //    ramp spurs (TERRAIN_RAMP), and 6 symmetric Vantage Points
  const paintPlateauSymmetric = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    level: number,
  ) => {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (!inBounds(x, y)) continue;
        const tile = terrain[y * width + x];
        if (withChannels && (tile === TERRAIN_WATER || tile === TERRAIN_BRIDGE))
          continue;
        setSymmetric(x, y, TERRAIN_OPEN);
        setElevationSymmetric(x, y, level);
      }
    }
  };

  const paintRampSymmetric = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
  ) => {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (!inBounds(x, y)) continue;
        const tile = terrain[y * width + x];
        if (withChannels && (tile === TERRAIN_WATER || tile === TERRAIN_BRIDGE))
          continue;
        setSymmetric(x, y, TERRAIN_RAMP);
        setElevationSymmetric(x, y, ELEVATION_PLAIN);
      }
    }
  };

  // (a) North & South Mid-Island Overlook Hills (+1) with highway ramp spurs
  paintPlateauSymmetric(33, 19, 36, 21, ELEVATION_HIGH_GROUND);
  // Leave the three-by-three supply landing area beside each spur open.
  paintRampSymmetric(33, 22, 34, 22);

  // (b) Broad West & East Bridge Overlook Hills (+1) commanding the main river crossings
  paintPlateauSymmetric(18, 20, 23, 22, ELEVATION_HIGH_GROUND);
  paintRampSymmetric(20, 23, 21, 23);

  // (c) Elongated South & North Flank Overlook Ridges (+1) guarding wadi approaches
  paintPlateauSymmetric(22, 35, 28, 37, ELEVATION_HIGH_GROUND);
  paintRampSymmetric(21, 35, 21, 36);
  paintRampSymmetric(25, 38, 26, 38);

  // (d) Rear Base Highland Knolls (+1) behind Blue & Red HQs with direct ramp spurs
  paintPlateauSymmetric(4, 44, 9, 46, ELEVATION_HIGH_GROUND);
  paintRampSymmetric(6, 43, 7, 43);

  // (e) Elongated South & North Sunken Crystal Wadis (-1) with 3-tile-wide ramp mouths
  paintPlateauSymmetric(27, 39, 35, 43, ELEVATION_VALLEY);
  paintRampSymmetric(26, 40, 26, 42);
  paintRampSymmetric(30, 38, 32, 38);
  paintRampSymmetric(36, 39, 36, 41);

  const makeVantage = (
    id: number,
    name: string,
    tileX: number,
    tileY: number,
  ): VantagePoint => ({
    id,
    name,
    tileX,
    tileY,
    ...tileCenter(tileX, tileY),
    radius: VANTAGE_AURA_RADIUS,
  });

  const vantagePoints: VantagePoint[] = [
    makeVantage(1, "North Island Overlook", 34, 20),
    makeVantage(2, "South Island Overlook", 37, 27),
    makeVantage(3, "West Bridge Overlook", 20, 21),
    makeVantage(4, "East Bridge Overlook", 51, 26),
    makeVantage(5, "South Flank Ridge", 25, 36),
    makeVantage(6, "North Flank Ridge", 46, 11),
  ];

  const objectives: ObjectiveSpec[] = [
    {
      id: "west-overlook",
      label: "A",
      name: "West Bridge Overlook",
      type: "vantage",
      tileX: 20,
      tileY: 21,
      ...tileCenter(20, 21),
      captureRadiusTiles: 3,
      buildPrivilege: "defensive",
      buildRadiusTiles: 3,
      vantagePointId: 3,
    },
    {
      id: "central-island",
      label: "B",
      name: "Central Island",
      type: "crossing",
      tileX: 36,
      tileY: 23,
      ...tileCenter(36, 23),
      captureRadiusTiles: 4,
      buildPrivilege: "forward",
      buildRadiusTiles: 6,
      linkedDepositIds: [3, 4],
    },
    {
      id: "east-overlook",
      label: "C",
      name: "East Bridge Overlook",
      type: "vantage",
      tileX: 51,
      tileY: 26,
      ...tileCenter(51, 26),
      captureRadiusTiles: 3,
      buildPrivilege: "defensive",
      buildRadiusTiles: 3,
      vantagePointId: 4,
    },
  ];

  return {
    width,
    height,
    terrain,
    deposits,
    elevation,
    vantagePoints,
    objectives,
  };
}
