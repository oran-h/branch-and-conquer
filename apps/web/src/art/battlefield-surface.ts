import type Phaser from "phaser";
import classicMeadowUrl from "./verdant-meadow.webp";
import type { Battlefield } from "@bac/shared";
import meadowUrl from "./verdant-meadow.jpg";
import meadowDetailUrl from "./meadow-detail.jpg";
import type { TerrainStyle } from "../settings";
import { TILE_PIXELS } from "../rendering/metrics";
import { TEAM_COLORS } from "./entity-textures";
import { BATTLEFIELDS, DEFAULT_BATTLEFIELD } from "@bac/content";
import { preloadAlpine } from "./alpine-surface";
import {
  drawCopperSurface,
  preloadCopperSurface,
} from "./copper-spring/surface";

const CLASSIC_MEADOW = "verdant-meadow-classic";
const MEADOW = "verdant-meadow";
const MEADOW_DETAIL = "meadow-detail";
const MEADOW_DETAIL_REPEAT = 256;

export function preloadSurface(scene: Phaser.Scene): void {
  scene.load.image(CLASSIC_MEADOW, classicMeadowUrl);
  preloadCopperSurface(scene);
  scene.load.image(MEADOW, meadowUrl);
  scene.load.image(MEADOW_DETAIL, meadowDetailUrl);
  preloadAlpine(scene);
}

function createUnderlayStamp(
  radius: number,
  innerColor: string,
  outerColor: string,
) {
  const size = Math.ceil(radius * 2);
  const stamp = document.createElement("canvas");
  stamp.width = size;
  stamp.height = size;
  const sc = stamp.getContext("2d")!;
  const g = sc.createRadialGradient(radius, radius, 6, radius, radius, radius);
  g.addColorStop(0, innerColor);
  g.addColorStop(1, outerColor);
  sc.fillStyle = g;
  sc.fillRect(0, 0, size, size);
  return stamp;
}

/** Subtly tints the earth under mountain ridges and dense woodland groves. */
function biomeUnderlays(c: CanvasRenderingContext2D, map: Battlefield) {
  const rockRadius = TILE_PIXELS * 1.1;
  const forestRadius = TILE_PIXELS * 1.05;
  const rockStamp = createUnderlayStamp(rockRadius, "#383d3066", "#383d3000");
  const forestStamp = createUnderlayStamp(
    forestRadius,
    "#1c33185e",
    "#1c331800",
  );
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const tile = map.terrain[y * map.width + x];
      const cx = (x + 0.5) * TILE_PIXELS;
      const cy = (y + 0.5) * TILE_PIXELS;
      if (tile === 1) c.drawImage(rockStamp, cx - rockRadius, cy - rockRadius);
      else if (tile === 4)
        c.drawImage(forestStamp, cx - forestRadius, cy - forestRadius);
    }
  }
}

function strokeRoad(
  c: CanvasRenderingContext2D,
  route: Path2D,
  outerScale = 1,
) {
  c.save();
  c.lineCap = "round";
  c.lineJoin = "round";
  for (const [width, color] of [
    [68 * outerScale, "#7a583816"],
    [54 * outerScale, "#a4895628"],
    [42 * outerScale, "#b89a6c3e"],
    [30 * outerScale, "#b1966d66"],
  ] as const) {
    c.lineWidth = width;
    c.strokeStyle = color;
    c.stroke(route);
  }
  for (const track of [-8 * outerScale, 8 * outerScale]) {
    c.save();
    c.translate(0, track);
    c.lineWidth = 3.6 * outerScale;
    c.strokeStyle = "#4c3b2c52";
    c.stroke(route);
    c.translate(0, 1.8);
    c.lineWidth = 1.4;
    c.strokeStyle = "#dec39266";
    c.stroke(route);
    c.restore();
  }
  c.restore();
}

function roadNetwork(
  c: CanvasRenderingContext2D,
  random: () => number,
  map: Battlefield,
) {
  const pt = (tx: number, ty: number) => ({
    x: tx * TILE_PIXELS,
    y: ty * TILE_PIXELS,
  });
  const blue = pt(8.5, 37.5);
  const westBridge = pt(27.5, 24.5);
  const midCenter = pt(35.5, 23.5);
  const eastBridge = pt(43.5, 23.0);
  const red = pt(63.5, 10.5);

  // Main armored highway passing through the two Mid-Island bridges
  const mainHighway = new Path2D();
  mainHighway.moveTo(blue.x, blue.y);
  mainHighway.quadraticCurveTo(
    18 * TILE_PIXELS,
    31 * TILE_PIXELS,
    westBridge.x,
    westBridge.y,
  );
  mainHighway.lineTo(midCenter.x, midCenter.y);
  mainHighway.lineTo(eastBridge.x, eastBridge.y);
  mainHighway.quadraticCurveTo(
    53 * TILE_PIXELS,
    16 * TILE_PIXELS,
    red.x,
    red.y,
  );
  strokeRoad(c, mainHighway, 1);

  // Secondary flank trails routing cleanly over the canal & flank bridges
  const northFlank = new Path2D();
  northFlank.moveTo(blue.x, blue.y);
  northFlank.quadraticCurveTo(
    13 * TILE_PIXELS,
    27 * TILE_PIXELS,
    11 * TILE_PIXELS,
    17 * TILE_PIXELS,
  );
  northFlank.quadraticCurveTo(
    9.5 * TILE_PIXELS,
    11 * TILE_PIXELS,
    15 * TILE_PIXELS,
    9.5 * TILE_PIXELS,
  );
  northFlank.lineTo(25.5 * TILE_PIXELS, 8 * TILE_PIXELS);
  northFlank.quadraticCurveTo(41 * TILE_PIXELS, 6 * TILE_PIXELS, red.x, red.y);
  strokeRoad(c, northFlank, 0.72);

  const southFlank = new Path2D();
  southFlank.moveTo(red.x, red.y);
  southFlank.quadraticCurveTo(
    58 * TILE_PIXELS,
    20 * TILE_PIXELS,
    60 * TILE_PIXELS,
    31 * TILE_PIXELS,
  );
  southFlank.quadraticCurveTo(
    62 * TILE_PIXELS,
    37 * TILE_PIXELS,
    56 * TILE_PIXELS,
    38.5 * TILE_PIXELS,
  );
  southFlank.lineTo(46.5 * TILE_PIXELS, 40 * TILE_PIXELS);
  southFlank.quadraticCurveTo(
    30 * TILE_PIXELS,
    41.5 * TILE_PIXELS,
    blue.x,
    blue.y,
  );
  strokeRoad(c, southFlank, 0.72);

  // Curved two-track dirt ramp spurs branching from the main roads onto each hill summit
  const addSpur = (
    x0: number,
    y0: number,
    cx: number,
    cy: number,
    x1: number,
    y1: number,
  ) => {
    const spur = new Path2D();
    spur.moveTo(x0 * TILE_PIXELS, y0 * TILE_PIXELS);
    spur.quadraticCurveTo(
      cx * TILE_PIXELS,
      cy * TILE_PIXELS,
      x1 * TILE_PIXELS,
      y1 * TILE_PIXELS,
    );
    strokeRoad(c, spur, 0.56);
  };
  addSpur(19.5, 28.2, 20.8, 24.2, 20.5, 21.3);
  addSpur(52.5, 19.8, 51.2, 23.8, 51.5, 26.7);
  addSpur(33.5, 23.8, 34.8, 22.4, 34.5, 20.5);
  addSpur(38.5, 24.2, 37.2, 25.6, 37.5, 27.5);
  addSpur(19.2, 38.8, 21.4, 36.2, 25.2, 36.3);
  addSpur(25.6, 36.6, 26.2, 38.6, 30.5, 41.0);
  addSpur(52.8, 9.2, 50.6, 11.8, 46.8, 11.7);
  addSpur(46.4, 11.4, 45.8, 9.4, 41.5, 7.0);
  // Rear Base Highland Knoll ramp spurs behind Blue & Red HQs
  addSpur(8.2, 38.2, 6.8, 42.2, 6.5, 45.0);
  addSpur(63.8, 9.8, 65.2, 5.8, 65.5, 3.0);

  // Grit & gravel speckles along the main axis
  c.save();
  for (let i = 0; i < 2800; i++) {
    const t = random();
    const x =
      blue.x + (red.x - blue.x) * t + (random() - 0.5) * TILE_PIXELS * 3.2;
    const y =
      blue.y +
      (red.y - blue.y) * t +
      (random() - 0.5) * TILE_PIXELS * 2.4 +
      Math.sin(t * Math.PI * 2) * 18;
    if (
      x < 0 ||
      y < 0 ||
      x >= map.width * TILE_PIXELS ||
      y >= map.height * TILE_PIXELS
    )
      continue;
    c.fillStyle = random() < 0.5 ? "#4a3b2a3c" : "#ebd4a03a";
    c.fillRect(x, y, 0.8 + random() * 2.8, 1);
  }
  c.restore();
}

function waterAndBridges(
  c: CanvasRenderingContext2D,
  random: () => number,
  map: Battlefield,
) {
  const tileAt = (tx: number, ty: number) =>
    tx < 0 || ty < 0 || tx >= map.width || ty >= map.height
      ? -1
      : map.terrain[ty * map.width + tx]!;

  const isAquatic = (tx: number, ty: number) => {
    const t = tileAt(tx, ty);
    return t === 2 || t === 3;
  };

  c.save();

  // Pass 1: Continuous organic shoreline dry bank + wet bank (batched into 2 path fills)
  const dryR = TILE_PIXELS * 0.76;
  const wetR = TILE_PIXELS * 0.65;
  c.fillStyle = "#6c6445";
  c.beginPath();
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      if (!isAquatic(x, y)) continue;
      if (
        isAquatic(x, y - 1) &&
        isAquatic(x, y + 1) &&
        isAquatic(x - 1, y) &&
        isAquatic(x + 1, y)
      )
        continue;
      const cx = (x + 0.5) * TILE_PIXELS,
        cy = (y + 0.5) * TILE_PIXELS;
      c.moveTo(cx + dryR, cy);
      c.arc(cx, cy, dryR, 0, Math.PI * 2);
    }
  }
  c.fill();

  c.fillStyle = "#3f4630";
  c.beginPath();
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      if (!isAquatic(x, y)) continue;
      if (
        isAquatic(x, y - 1) &&
        isAquatic(x, y + 1) &&
        isAquatic(x - 1, y) &&
        isAquatic(x + 1, y)
      )
        continue;
      const cx = (x + 0.5) * TILE_PIXELS,
        cy = (y + 0.5) * TILE_PIXELS;
      c.moveTo(cx + wetR, cy);
      c.arc(cx, cy, wetR, 0, Math.PI * 2);
    }
  }
  c.fill();

  // Pass 2: Seamless deep teal water fill (+1px overlap eliminates grid lines completely)
  c.fillStyle = "#194f68";
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      if (!isAquatic(x, y)) continue;
      c.fillRect(
        x * TILE_PIXELS - 1,
        y * TILE_PIXELS - 1,
        TILE_PIXELS + 2,
        TILE_PIXELS + 2,
      );
    }
  }

  // Pass 3: Deep channel center + shallow coastal highlight ONLY against dry land
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      if (!isAquatic(x, y)) continue;
      const px = x * TILE_PIXELS,
        py = y * TILE_PIXELS;
      const n = isAquatic(x, y - 1),
        s = isAquatic(x, y + 1),
        w = isAquatic(x - 1, y),
        e = isAquatic(x + 1, y);

      if (n && s && w && e) {
        c.fillStyle = "#123c5299";
        c.fillRect(px - 1, py - 1, TILE_PIXELS + 2, TILE_PIXELS + 2);
      }

      // Coastal shallows along land borders only
      c.fillStyle = "#2d7c9988";
      if (!n) c.fillRect(px, py, TILE_PIXELS, 8);
      if (!s) c.fillRect(px, py + TILE_PIXELS - 8, TILE_PIXELS, 8);
      if (!w) c.fillRect(px, py, 8, TILE_PIXELS);
      if (!e) c.fillRect(px + TILE_PIXELS - 8, py, 8, TILE_PIXELS);

      c.fillStyle = "#91b8ad66";
      if (!n) c.fillRect(px, py, TILE_PIXELS, 2);
      if (!s) c.fillRect(px, py + TILE_PIXELS - 2, TILE_PIXELS, 2);
      if (!w) c.fillRect(px, py, 2, TILE_PIXELS);
      if (!e) c.fillRect(px + TILE_PIXELS - 2, py, 2, TILE_PIXELS);

      // Diagonal cel-shaded river flow shimmer & ripples on water tiles
      if (tileAt(x, y) === 2) {
        c.fillStyle = "#7ed0ed34";
        const rx = px + 6 + random() * 18;
        const ry = py + 8 + random() * 24;
        c.fillRect(rx, ry, 10 + random() * 14, 2);
        if (random() < 0.55) {
          c.fillStyle = "#0b2a3b44";
          c.fillRect(px + 8 + random() * 16, py + 14 + random() * 18, 12, 2);
        }
      }
    }
  }

  // Pass 4: Water cast shadows under bridges
  c.fillStyle = "#081c2866";
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      if (tileAt(x, y) !== 3) continue;
      c.fillRect(
        x * TILE_PIXELS + 5,
        y * TILE_PIXELS + 6,
        TILE_PIXELS,
        TILE_PIXELS,
      );
    }
  }

  // Pass 5: the bridge decks. They are also drawn again over the ships that
  // sail under them (see `bridgeDeckPatches`).
  drawBridgeDecks(c, map);
  c.restore();
}

/** A rectangle of tiles, both ends included. */
export interface TileRegion {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Red Alert style heavy concrete and steel bridges (terrain 3) inside
 * `region` (the whole map by default). Used for the ground texture and, again,
 * for the decks drawn above ships that sail under a bridge.
 */
export function drawBridgeDecks(
  c: CanvasRenderingContext2D,
  map: Battlefield,
  region: TileRegion = { x0: 0, y0: 0, x1: map.width - 1, y1: map.height - 1 },
) {
  const tileAt = (tx: number, ty: number) =>
    tx < 0 || ty < 0 || tx >= map.width || ty >= map.height
      ? -1
      : map.terrain[ty * map.width + tx]!;
  const isAquatic = (tx: number, ty: number) => {
    const t = tileAt(tx, ty);
    return t === 2 || t === 3;
  };
  c.save();
  for (let y = region.y0; y <= region.y1; y++) {
    for (let x = region.x0; x <= region.x1; x++) {
      if (tileAt(x, y) !== 3) continue;
      const px = x * TILE_PIXELS,
        py = y * TILE_PIXELS;
      const nBridge = tileAt(x, y - 1) === 3;
      const sBridge = tileAt(x, y + 1) === 3;
      const wBridge = tileAt(x - 1, y) === 3;
      const eBridge = tileAt(x + 1, y) === 3;
      const horizontalSpan = wBridge || eBridge || (!nBridge && !sBridge);

      // Approach ramps / stone abutments where bridge meets land
      c.fillStyle = "#52554c";
      if (!isAquatic(x - 1, y)) c.fillRect(px - 8, py + 2, 10, TILE_PIXELS - 4);
      if (!isAquatic(x + 1, y))
        c.fillRect(px + TILE_PIXELS - 2, py + 2, 10, TILE_PIXELS - 4);
      if (!isAquatic(x, y - 1)) c.fillRect(px + 2, py - 8, TILE_PIXELS - 4, 10);
      if (!isAquatic(x, y + 1))
        c.fillRect(px + 2, py + TILE_PIXELS - 2, TILE_PIXELS - 4, 10);

      // Continuous armored deck base (seamless between adjacent bridge tiles)
      c.fillStyle = "#484c45";
      c.fillRect(px - 0.5, py - 0.5, TILE_PIXELS + 1, TILE_PIXELS + 1);
      c.fillStyle = "#7a7d72";
      c.fillRect(
        px + (wBridge ? 0 : 2),
        py + (nBridge ? 0 : 2),
        TILE_PIXELS - (wBridge ? 0 : 2) - (eBridge ? 0 : 2),
        TILE_PIXELS - (nBridge ? 0 : 2) - (sBridge ? 0 : 2),
      );

      // Steel expansion joints & subtle surface treads
      c.fillStyle = "#3a3d3755";
      if (horizontalSpan) {
        c.fillRect(px, py + 4, TILE_PIXELS, 1.5);
        c.fillRect(px, py + TILE_PIXELS - 5.5, TILE_PIXELS, 1.5);
        for (let sx = 10; sx < TILE_PIXELS; sx += 16)
          c.fillRect(px + sx, py + 5, 1.5, TILE_PIXELS - 10);
      } else {
        c.fillRect(px + 4, py, 1.5, TILE_PIXELS);
        c.fillRect(px + TILE_PIXELS - 5.5, py, 1.5, TILE_PIXELS);
        for (let sy = 10; sy < TILE_PIXELS; sy += 16)
          c.fillRect(px + 5, py + sy, TILE_PIXELS - 10, 1.5);
      }

      // Roadway yellow-ivory lane divider markings down the middle of 2- or 3-tile bridges
      c.fillStyle = "#dcd09c7a";
      if (horizontalSpan && nBridge && sBridge) {
        c.fillRect(px + 6, py + TILE_PIXELS / 2 - 1.5, 12, 3);
        c.fillRect(px + 26, py + TILE_PIXELS / 2 - 1.5, 12, 3);
      } else if (sBridge && tileAt(x, y - 1) !== 3 && tileAt(x, y + 2) !== 3) {
        c.fillRect(px + 6, py + TILE_PIXELS - 2, 12, 3);
        c.fillRect(px + 26, py + TILE_PIXELS - 2, 12, 3);
      } else if (eBridge && tileAt(x - 1, y) !== 3 && tileAt(x + 2, y) !== 3) {
        c.fillRect(px + TILE_PIXELS - 2, py + 6, 3, 12);
        c.fillRect(px + TILE_PIXELS - 2, py + 26, 3, 12);
      }

      // Steel guardrails & warning trim strictly along water-facing edges (tile === 2)
      const drawRail = (
        rx: number,
        ry: number,
        rw: number,
        rh: number,
        horiz: boolean,
      ) => {
        c.fillStyle = "#242c2a";
        c.fillRect(rx, ry, rw, rh);
        c.fillStyle = "#cfc397";
        c.fillRect(
          rx + (horiz ? 2 : 1.5),
          ry + (horiz ? 1.5 : 2),
          rw - (horiz ? 4 : 3),
          rh - (horiz ? 3 : 4),
        );
      };
      if (tileAt(x, y - 1) === 2) drawRail(px, py, TILE_PIXELS, 5, true);
      if (tileAt(x, y + 1) === 2)
        drawRail(px, py + TILE_PIXELS - 5, TILE_PIXELS, 5, true);
      if (tileAt(x - 1, y) === 2) drawRail(px, py, 5, TILE_PIXELS, false);
      if (tileAt(x + 1, y) === 2)
        drawRail(px + TILE_PIXELS - 5, py, 5, TILE_PIXELS, false);
    }
  }
  c.restore();
}

/**
 * The bridges of the map, one rectangle per connected bridge, grown by a tile
 * so the ramps and rails around its edge are included. Each one gets its own
 * small deck image above the ships, so a ship sails visibly under it.
 */
export function bridgeDeckPatches(map: Battlefield): TileRegion[] {
  const seen = new Set<number>();
  const patches: TileRegion[] = [];
  for (let start = 0; start < map.terrain.length; start++) {
    if (map.terrain[start] !== 3 || seen.has(start)) continue;
    const patch = { x0: map.width, y0: map.height, x1: 0, y1: 0 };
    const stack = [start];
    seen.add(start);
    while (stack.length) {
      const tile = stack.pop()!;
      const x = tile % map.width,
        y = Math.floor(tile / map.width);
      patch.x0 = Math.min(patch.x0, x);
      patch.y0 = Math.min(patch.y0, y);
      patch.x1 = Math.max(patch.x1, x);
      patch.y1 = Math.max(patch.y1, y);
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const nx = x + dx,
          ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
        const next = ny * map.width + nx;
        if (map.terrain[next] === 3 && !seen.has(next)) {
          seen.add(next);
          stack.push(next);
        }
      }
    }
    patches.push({
      x0: Math.max(0, patch.x0 - 1),
      y0: Math.max(0, patch.y0 - 1),
      x1: Math.min(map.width - 1, patch.x1 + 1),
      y1: Math.min(map.height - 1, patch.y1 + 1),
    });
  }
  return patches;
}

/**
 * The ground of a headquarters (#316): a sandy army yard with tonal
 * variation, wind ripples, grain, mud, tire tracks and a painted launch lane
 * on the side its new units leave from. It is drawn on its own
 * canvas and cut out with a blurred, irregular mask, so its edge fades into
 * the grass instead of ending at a hard border. It stays inside the
 * headquarters' clearance ring. Deterministic: every variation comes from a
 * fixed hash, not the surface's random generator.
 */
function armyYard(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  team: 0 | 1,
) {
  const R = 110,
    margin = 40,
    size = (R + margin) * 2;
  const hash = (n: number) => {
    const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return v - Math.floor(v);
  };
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const g = canvas.getContext("2d")!;
  g.translate(size / 2, size / 2);
  // New units leave a headquarters on its enemy-facing side (east for blue,
  // west for red; see productionExits), so red's yard is drawn mirrored and
  // its launch lane faces west.
  g.scale(team === 0 ? 1 : -1, 1);
  const blob = (
    bx: number,
    by: number,
    radius: number,
    color: string,
    alpha: number,
  ) => {
    const gradient = g.createRadialGradient(bx, by, 0, bx, by, radius);
    gradient.addColorStop(0, color + alpha.toString(16).padStart(2, "0"));
    gradient.addColorStop(1, color + "00");
    g.fillStyle = gradient;
    g.fillRect(bx - radius, by - radius, radius * 2, radius * 2);
  };
  const span = R + margin;
  g.fillStyle = "#b39c6c";
  g.fillRect(-span, -span, span * 2, span * 2);
  // Broad tonal variation: sun-bleached and darker, damper sand.
  for (let i = 0; i < 90; i++) {
    const bx = (hash(i) * 2 - 1) * span,
      by = (hash(i + 700) * 2 - 1) * span,
      light = hash(i + 1400) < 0.5;
    blob(
      bx,
      by,
      16 + hash(i + 2100) * 34,
      light ? "#d2bc8c" : "#8e7a52",
      light ? 0x55 : 0x40,
    );
  }
  // Wind ripples: short wavy crests with a lit side and a shaded side.
  g.lineWidth = 1;
  for (let i = 0; i < 52; i++) {
    const rx = (hash(i + 3000) * 2 - 1) * R,
      ry = (hash(i + 3100) * 2 - 1) * R,
      length = 14 + hash(i + 3200) * 22;
    for (const [dy, color] of [
      [0, "#e0cfa255"],
      [1.2, "#7c6a4655"],
    ] as const) {
      g.strokeStyle = color;
      g.beginPath();
      g.moveTo(rx, ry + dy);
      g.quadraticCurveTo(rx + length / 2, ry + dy - 3, rx + length, ry + dy);
      g.stroke();
    }
  }
  // Fine grain: single light and dark sand grains.
  for (let i = 0; i < 3400; i++) {
    const gx = (hash(i + 5000) * 2 - 1) * span,
      gy = (hash(i + 9000) * 2 - 1) * span,
      tone = hash(i + 13000);
    g.fillStyle =
      tone < 0.4 ? "#7d6a4677" : tone < 0.75 ? "#d8c595aa" : "#a28b5e99";
    g.fillRect(gx, gy, tone > 0.92 ? 2 : 1, tone > 0.92 ? 2 : 1);
  }
  // Mud where vehicles churn the ground: wet dark centres, drier rims.
  for (const [mx, my, rx, ry] of [
    [-58, 62, 28, 15],
    [40, 72, 30, 12],
    [74, -6, 15, 24],
  ] as const) {
    g.fillStyle = "#7d65408c";
    g.beginPath();
    g.ellipse(mx, my, rx, ry, 0.3, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#5a4529b0";
    g.beginPath();
    g.ellipse(mx + 2, my + 1, rx * 0.6, ry * 0.55, 0.3, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#c9b48a66";
    g.beginPath();
    g.ellipse(
      mx - rx * 0.2,
      my - ry * 0.25,
      rx * 0.25,
      ry * 0.15,
      0.3,
      0,
      Math.PI * 2,
    );
    g.fill();
  }
  // Tire tracks running out through the front of the yard, with treads.
  for (const offset of [-9, 9]) {
    g.lineWidth = 4;
    g.strokeStyle = "#7a664488";
    g.beginPath();
    g.moveTo(span, 40 + offset);
    g.bezierCurveTo(60, 40 + offset, 30, 70 + offset, -20 + offset, span);
    g.stroke();
    g.lineWidth = 1;
    g.setLineDash([2, 3]);
    g.strokeStyle = "#5f4f3399";
    g.stroke();
    g.setLineDash([]);
  }
  // The launch lane on the side new units leave from: two dashed edge lines
  // and team-colored chevrons pointing out, readable when units gather there.
  g.lineWidth = 2;
  g.setLineDash([6, 5]);
  g.strokeStyle = "#ece2c0aa";
  for (const ly of [-34, 34]) {
    g.beginPath();
    g.moveTo(58, ly);
    g.lineTo(R + 6, ly);
    g.stroke();
  }
  g.setLineDash([]);
  g.fillStyle = TEAM_COLORS[team];
  for (const cx of [66, 82, 98]) {
    g.beginPath();
    g.moveTo(cx, -16);
    g.lineTo(cx + 9, 0);
    g.lineTo(cx, 16);
    g.lineTo(cx - 5, 16);
    g.lineTo(cx + 4, 0);
    g.lineTo(cx - 5, -16);
    g.closePath();
    g.fill();
  }
  // Cut the yard out with an irregular, blurred mask: a rounded square whose
  // edge wanders, softened so the sand fades into the grass.
  const edge = new Path2D();
  const points = 96;
  for (let i = 0; i <= points; i++) {
    const a = (i / points) * Math.PI * 2,
      cos = Math.cos(a),
      sin = Math.sin(a);
    // A superellipse: square-ish with rounded corners.
    const square = Math.pow(
      Math.pow(Math.abs(cos), 5) + Math.pow(Math.abs(sin), 5),
      -1 / 5,
    );
    const radius =
      R * square * 0.97 +
      (hash(i + 20000) - 0.5) * 18 +
      Math.sin(a * 7 + team) * 5;
    if (i === 0) edge.moveTo(cos * radius, sin * radius);
    else edge.lineTo(cos * radius, sin * radius);
  }
  edge.closePath();
  g.globalCompositeOperation = "destination-in";
  g.filter = "blur(9px)";
  g.fillStyle = "#000";
  g.fill(edge);
  g.filter = "none";
  g.globalCompositeOperation = "source-over";
  c.drawImage(canvas, x - size / 2, y - size / 2);
}

export function drawSurface(
  scene: Phaser.Scene,
  c: CanvasRenderingContext2D,
  random: () => number,
  map: Battlefield,
  style: TerrainStyle = "classic",
): void {
  if (map.id === "copper-spring") {
    drawCopperSurface(scene, c, random, map);
    for (const team of [0, 1] as const) {
      const [x, y] = BATTLEFIELDS[map.id].headquarters[team];
      armyYard(c, (x + 0.5) * TILE_PIXELS, (y + 0.5) * TILE_PIXELS, team);
    }
    return;
  }
  const width = map.width * TILE_PIXELS;
  const height = map.height * TILE_PIXELS;
  c.fillStyle = "#566341";
  c.fillRect(0, 0, width, height);
  const meadowKey = style === "realistic" ? MEADOW : CLASSIC_MEADOW;
  if (scene.textures.exists(meadowKey)) {
    c.drawImage(
      scene.textures.get(meadowKey).getSourceImage() as HTMLImageElement,
      0,
      0,
      width,
      height,
    );
    c.fillStyle = "#233d3530";
    c.fillRect(0, 0, width, height);
  }
  if (style === "realistic" && scene.textures.exists(MEADOW_DETAIL)) {
    const detail = scene.textures
      .get(MEADOW_DETAIL)
      .getSourceImage() as HTMLImageElement;
    const pattern = c.createPattern(detail, "repeat");
    if (pattern) {
      const scale = MEADOW_DETAIL_REPEAT / detail.width;
      pattern.setTransform(new DOMMatrix().scale(scale));
      c.save();
      c.globalCompositeOperation = "soft-light";
      c.globalAlpha = 0.56;
      c.fillStyle = pattern;
      c.fillRect(0, 0, width, height);
      c.restore();
    }
  }
  biomeUnderlays(c, map);
  topographyRelief(c, map);
  if (map.id === "tidal-reach") {
    for (const team of [0, 1] as const) {
      const [x, y] = BATTLEFIELDS[map.id].headquarters[team];
      armyYard(c, (x + 0.5) * TILE_PIXELS, (y + 0.5) * TILE_PIXELS, team);
    }
    // Painting the sea last trims the coastal yards to the actual shoreline.
    waterAndBridges(c, random, map);
    return;
  }
  const battlefieldId = map.id ?? DEFAULT_BATTLEFIELD;
  if (battlefieldId === "verdant-divide") roadNetwork(c, random, map);
  waterAndBridges(c, random, map);
  for (const team of [0, 1] as const) {
    const [x, y] = BATTLEFIELDS[battlefieldId].headquarters[team];
    armyYard(c, (x + 0.5) * TILE_PIXELS, (y + 0.5) * TILE_PIXELS, team);
  }
}

function hash2(ix: number, iy: number, seed: number): number {
  let n =
    Math.imul(ix, 374761393) +
    Math.imul(iy, 668265263) +
    Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function valueNoise2D(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm2D(x: number, y: number, seed: number, octaves = 4): number {
  let value = 0;
  let amp = 0.5;
  let px = x;
  let py = y;
  for (let i = 0; i < octaves; i++) {
    value += amp * valueNoise2D(px, py, seed + i * 97);
    // Rotate domain between octaves so no grid axis aligns
    const nx = (px * 0.8 - py * 0.6) * 2.02;
    const ny = (px * 0.6 + py * 0.8) * 2.02;
    px = nx;
    py = ny;
    amp *= 0.5;
  }
  return value;
}

/**
 * Renders flat-topped elevated plateaus/mesas (+1) with a visible vertical cliff
 * drop-off and flat-floored sunken wadi depressions (-1) with a recessed cliff wall.
 */
export function topographyRelief(
  c: CanvasRenderingContext2D,
  map: Battlefield,
): void {
  const { width, height, elevation } = map;
  if (!elevation) return;

  const elevAt = (x: number, y: number): number => {
    if (x < 0 || y < 0 || x >= width || y >= height) return 0;
    return elevation[y * width + x] ?? 0;
  };

  // Group contiguous tiles of a target elevation into organic landforms
  const findClusters = (targetElev: number) => {
    const seen = new Uint8Array(width * height);
    const clusters: {
      cx: number;
      cy: number;
      rx: number;
      ry: number;
      seed: number;
    }[] = [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        if (seen[idx] || elevAt(x, y) !== targetElev) continue;
        const queue = [idx];
        seen[idx] = 1;
        let minX = x,
          maxX = x,
          minY = y,
          maxY = y;
        for (let i = 0; i < queue.length; i++) {
          const cur = queue[i]!;
          const cx = cur % width,
            cy = Math.floor(cur / width);
          if (cx < minX) minX = cx;
          if (cx > maxX) maxX = cx;
          if (cy < minY) minY = cy;
          if (cy > maxY) maxY = cy;
          for (const [dx, dy] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ] as const) {
            const nx = cx + dx,
              ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
            const nIdx = ny * width + nx;
            if (!seen[nIdx] && elevAt(nx, ny) === targetElev) {
              seen[nIdx] = 1;
              queue.push(nIdx);
            }
          }
        }
        clusters.push({
          cx: ((minX + maxX + 1) / 2) * TILE_PIXELS,
          cy: ((minY + maxY + 1) / 2) * TILE_PIXELS,
          rx: ((maxX - minX + 1) / 2) * TILE_PIXELS,
          ry: ((maxY - minY + 1) / 2) * TILE_PIXELS,
          seed: minX * 37 + minY * 73,
        });
      }
    }
    return clusters;
  };

  const canvasW = width * TILE_PIXELS;
  const canvasH = height * TILE_PIXELS;
  const density = c.canvas.width / canvasW;
  // Sample each landform in logical pixels; drawImage maps the shaded patch
  // back through the ground context's scale, including on density-2 textures.
  const patch = document.createElement("canvas");
  const ctx = patch.getContext("2d", { willReadFrequently: true })!;
  function sample(x: number, y: number, w: number, h: number) {
    patch.width = w;
    patch.height = h;
    ctx.drawImage(
      c.canvas,
      x * density,
      y * density,
      w * density,
      h * density,
      0,
      0,
      w,
      h,
    );
    return ctx.getImageData(0, 0, w, h);
  }

  /**
   * Normalized rounded-rectangle distance (0 at center, ~1 at outer perimeter)
   * so both compact knolls (4x3) and elongated ridges/wadis (7x3, 9x5) keep
   * their true tactical proportions with rounded organic corners.
   */
  const roundedLandformDist = (
    wx: number,
    wy: number,
    cx: number,
    cy: number,
    rx: number,
    ry: number,
  ): number => {
    const cornerR = Math.min(rx, ry) * 0.78;
    const flatX = Math.max(0, rx - cornerR);
    const flatY = Math.max(0, ry - cornerR);
    const qx = Math.max(0, Math.abs(wx - cx) - flatX) / cornerR;
    const qy = Math.max(0, Math.abs(wy - cy) - flatY) / cornerR;
    const cornerDist = Math.hypot(qx, qy);
    if (cornerDist > 0) {
      // Smoothly blend inner flat core distance (0..0.32) with outer rounded rim (0.32..1.0+)
      const coreRatio =
        Math.max(
          flatX > 0 ? Math.min(1, Math.abs(wx - cx) / flatX) : 0,
          flatY > 0 ? Math.min(1, Math.abs(wy - cy) / flatY) : 0,
        ) * 0.32;
      return coreRatio + cornerDist * 0.68;
    }
    return (
      Math.max(
        flatX > 0 ? Math.abs(wx - cx) / flatX : 0,
        flatY > 0 ? Math.abs(wy - cy) / flatY : 0,
      ) * 0.32
    );
  };

  const smoothstep = (a: number, b: number, v: number) => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;

  // 1. Elevated Hill Plateaus & Ridges (+1):
  //    Wide 3D sloped granite cliff skirt all around (sunlit silver-gray on NW/W,
  //    steep dark charcoal cliff wall on S/SE + deep ground shadow) surrounding a
  //    spacious flat golden-olive grassy summit dome ("יש מקום בכיפה").
  for (const h of findClusters(1)) {
    const pad = 64;
    const x0 = Math.max(0, Math.floor(h.cx - h.rx - pad));
    const y0 = Math.max(0, Math.floor(h.cy - h.ry - pad));
    const x1 = Math.min(canvasW, Math.ceil(h.cx + h.rx + pad));
    const y1 = Math.min(canvasH, Math.ceil(h.cy + h.ry + pad));
    const bw = x1 - x0;
    const bh = y1 - y0;
    if (bw <= 4 || bh <= 4) continue;

    const out = sample(x0, y0, bw, bh);
    const src = out.data;
    const dst = out.data;

    // Outer base footprint is wider and shifted SE (+5, +11);
    // Inner flat summit dome is inset and shifted NW (-4, -11) -> 22px 3D vertical relief!
    const baseCx = h.cx + 4;
    const baseCy = h.cy + 10;
    const baseRx = h.rx + 22;
    const baseRy = h.ry + 24;

    const topCx = h.cx - 4;
    const topCy = h.cy - 12;
    const topRx = Math.max(28, h.rx - 4);
    const topRy = Math.max(24, h.ry - 6);

    const dBaseBuf = new Float32Array(bw * bh);
    const dTopBuf = new Float32Array(bw * bh);
    const hSlopeBuf = new Float32Array(bw * bh);

    for (let py = 0; py < bh; py++) {
      const wy = y0 + py;
      for (let px = 0; px < bw; px++) {
        const wx = x0 + px;
        const idx = py * bw + px;

        const warpBase =
          (fbm2D(wx * 0.025, wy * 0.025, h.seed, 3) - 0.5) * 0.18 +
          (fbm2D(wx * 0.08, wy * 0.08, h.seed + 13, 2) - 0.5) * 0.07;
        const warpTop =
          (fbm2D(wx * 0.032, wy * 0.032, h.seed + 29, 3) - 0.5) * 0.15 +
          (fbm2D(wx * 0.11, wy * 0.11, h.seed + 47, 2) - 0.5) * 0.06;

        const dB =
          roundedLandformDist(wx, wy, baseCx, baseCy, baseRx, baseRy) +
          warpBase;
        const dT =
          roundedLandformDist(wx, wy, topCx, topCy, topRx, topRy) + warpTop;

        dBaseBuf[idx] = dB;
        dTopBuf[idx] = dT;

        if (dB >= 1.05) {
          hSlopeBuf[idx] = 0;
          continue;
        }
        // Smoothly rises from 0 at the outer base (dB = 1.0) to 1 at the summit rim (dT <= 0.92)
        const tBase = smoothstep(1.02, 0.45, dB);
        const tTop = smoothstep(1.06, 0.88, dT);
        const rawH = Math.min(1, Math.max(tBase * 0.72, tTop));

        // Add rugged 3D rock crags & ledges strictly on the sloped cliff skirt (fades to 0 on the flat dome!)
        const onSkirt =
          smoothstep(0.02, 0.25, rawH) * smoothstep(0.99, 0.78, dT);
        const crag1 = fbm2D(wx * 0.065, wy * 0.065, h.seed + 61, 3) - 0.5;
        const crag2 =
          1 - Math.abs(2 * fbm2D(wx * 0.11, wy * 0.11, h.seed + 83, 2) - 1);
        hSlopeBuf[idx] = rawH + onSkirt * (crag1 * 0.22 + (crag2 - 0.5) * 0.16);
      }
    }

    for (let py = 2; py < bh - 2; py++) {
      const wy = y0 + py;
      for (let px = 2; px < bw - 2; px++) {
        const wx = x0 + px;
        const idx = py * bw + px;
        const p = idx * 4;
        const dB = dBaseBuf[idx]!;
        const dT = dTopBuf[idx]!;

        const inBase = smoothstep(1.03, 0.92, dB);
        if (inBase <= 0.005) {
          // Deep, soft SE cast shadow on the surrounding meadow
          const sx = Math.max(0, px - 18);
          const sy = Math.max(0, py - 20);
          const sDb = dBaseBuf[sy * bw + sx]!;
          const sDt = dTopBuf[sy * bw + sx]!;
          const shadow =
            Math.max(
              smoothstep(1.04, 0.78, sDb) * 0.36,
              smoothstep(1.08, 0.82, sDt) * 0.44,
            ) +
            smoothstep(1.08, 0.98, dB) * 0.2;
          if (shadow > 0.005) {
            const k = Math.max(0.46, 1 - shadow);
            dst[p] = Math.round(src[p]! * k);
            dst[p + 1] = Math.round(src[p + 1]! * k);
            dst[p + 2] = Math.round(src[p + 2]! * k);
          }
          continue;
        }

        // 1) 3D Sloped Granite Cliff Skirt shading (from heightfield normals)
        const dhx = (hSlopeBuf[idx + 1]! - hSlopeBuf[idx - 1]!) * 28;
        const dhy =
          (hSlopeBuf[(py + 1) * bw + px]! - hSlopeBuf[(py - 1) * bw + px]!) *
          28;
        const invLen = 1 / Math.hypot(dhx, dhy, 1);
        const nx = -dhx * invLen;
        const ny = -dhy * invLen;
        const nz = invLen;

        // NW sun direction (-0.65, -0.65, 0.39) for strong NW highlight vs deep SE cliff shadow
        const dot = Math.max(0, nx * -0.65 + ny * -0.65 + nz * 0.39);
        const crevices = fbm2D(wx * 0.16, wy * 0.16, h.seed + 101, 3);
        const strata = fbm2D(wx * 0.035, wy * 0.22, h.seed + 117, 2);
        const footDarken = 0.6 + 0.4 * Math.min(1, hSlopeBuf[idx]!);
        const rockLight =
          (0.28 + dot * 1.3 + (crevices - 0.5) * 0.28 + (strata - 0.5) * 0.16) *
          footDarken;

        // Alpine mountain granite palette for the steep outer cliff slopes
        const rockR = Math.min(242, 152 * rockLight);
        const rockG = Math.min(238, 146 * rockLight);
        const rockB = Math.min(226, 134 * rockLight);

        // 2) Spacious Flat Mountainous Rocky Summit Crown (מראה הררי — משטח סלע רמה שטוח ללא דשא)
        const domeSlab = fbm2D(wx * 0.045, wy * 0.045, h.seed + 131, 3);
        const domeGrain = fbm2D(wx * 0.14, wy * 0.14, h.seed + 157, 3);
        const domeCrack =
          1 - Math.abs(2 * fbm2D(wx * 0.08, wy * 0.08, h.seed + 179, 2) - 1);
        // Subtle NW-to-SE directional light across the flat mountain summit
        const domeTilt =
          ((topCx - wx) / Math.max(40, topRx) +
            (topCy - wy) / Math.max(40, topRy)) *
          0.07;
        const domeLight =
          1.02 +
          domeTilt +
          (domeSlab - 0.5) * 0.22 +
          (domeGrain - 0.5) * 0.14 -
          Math.pow(1 - domeCrack, 3) * 0.18;

        // Sunlit weathered mountain rock slab on the flat summit plateau
        let topR = 166 * domeLight;
        let topG = 158 * domeLight;
        let topB = 142 * domeLight;

        // Crisp rocky escarpment crest lip where the flat mountain crown drops off into the cliff
        const rimBand = smoothstep(0.74, 0.9, dT) * smoothstep(1.03, 0.9, dT);
        const rimLit = dot > 0.36 ? 1.24 : 0.72;
        topR = mix(topR, 178 * rimLit, rimBand * 0.65);
        topG = mix(topG, 170 * rimLit, rimBand * 0.65);
        topB = mix(topB, 154 * rimLit, rimBand * 0.65);

        const inTop = smoothstep(0.96, 0.8, dT);
        const skirtR = mix(src[p]!, rockR, inBase);
        const skirtG = mix(src[p + 1]!, rockG, inBase);
        const skirtB = mix(src[p + 2]!, rockB, inBase);

        dst[p] = Math.min(
          255,
          Math.max(0, Math.round(mix(skirtR, topR, inTop))),
        );
        dst[p + 1] = Math.min(
          255,
          Math.max(0, Math.round(mix(skirtG, topG, inTop))),
        );
        dst[p + 2] = Math.min(
          255,
          Math.max(0, Math.round(mix(skirtB, topB, inTop))),
        );
      }
    }
    ctx.putImageData(out, 0, 0);
    c.drawImage(patch, x0, y0);
  }

  // 2. Sunken Wadis & Canyon Gullies (-1):
  //    Sharp overhanging canyon rim dropping into a deep northern cliff shadow,
  //    stepped earthen canyon terraces, and a water-carved dry riverbed wadi floor.
  for (const v of findClusters(-1)) {
    const pad = 56;
    const x0 = Math.max(0, Math.floor(v.cx - v.rx - pad));
    const y0 = Math.max(0, Math.floor(v.cy - v.ry - pad));
    const x1 = Math.min(canvasW, Math.ceil(v.cx + v.rx + pad));
    const y1 = Math.min(canvasH, Math.ceil(v.cy + v.ry + pad));
    const bw = x1 - x0;
    const bh = y1 - y0;
    if (bw <= 4 || bh <= 4) continue;

    const out = sample(x0, y0, bw, bh);
    const src = out.data;
    const dst = out.data;

    // Outer canyon cut vs deeply recessed inner wadi floor (shifted SE +6, +18
    // so the northern overhanging canyon wall is tall and casts a deep interior shadow!)
    const rimCx = v.cx;
    const rimCy = v.cy;
    const rimRx = v.rx + 16;
    const rimRy = v.ry + 16;

    const floorCx = v.cx + 6;
    const floorCy = v.cy + 16;
    const floorRx = Math.max(28, v.rx - 10);
    const floorRy = Math.max(20, v.ry - 14);

    const dRimBuf = new Float32Array(bw * bh);
    const dFloorBuf = new Float32Array(bw * bh);
    const depthBuf = new Float32Array(bw * bh);

    for (let py = 0; py < bh; py++) {
      const wy = y0 + py;
      for (let px = 0; px < bw; px++) {
        const wx = x0 + px;
        const idx = py * bw + px;

        const warpRim =
          (fbm2D(wx * 0.028, wy * 0.028, v.seed, 3) - 0.5) * 0.16 +
          (fbm2D(wx * 0.09, wy * 0.09, v.seed + 19, 2) - 0.5) * 0.06;
        const warpFloor =
          (fbm2D(wx * 0.032, wy * 0.032, v.seed + 37, 3) - 0.5) * 0.15 +
          (fbm2D(wx * 0.1, wy * 0.1, v.seed + 59, 2) - 0.5) * 0.05;

        const dR =
          roundedLandformDist(wx, wy, rimCx, rimCy, rimRx, rimRy) + warpRim;
        const dF =
          roundedLandformDist(wx, wy, floorCx, floorCy, floorRx, floorRy) +
          warpFloor;

        dRimBuf[idx] = dR;
        dFloorBuf[idx] = dF;

        if (dR >= 1.03) {
          depthBuf[idx] = 0;
          continue;
        }
        const tRim = smoothstep(1.01, 0.38, dR);
        const tFloor = smoothstep(1.05, 0.85, dF);
        const rawD = Math.min(1, Math.max(tRim * 0.74, tFloor));

        // Stepped canyon terrace shelves along the wadi descent
        const terraceSteps = Math.floor(rawD * 4) / 4;
        const terracedD = mix(rawD, terraceSteps, 0.28);

        const onWall =
          smoothstep(0.02, 0.22, rawD) * smoothstep(0.98, 0.76, dF);
        const gullyCrag = fbm2D(wx * 0.07, wy * 0.07, v.seed + 73, 3) - 0.5;
        depthBuf[idx] = -(terracedD + onWall * gullyCrag * 0.2);
      }
    }

    for (let py = 2; py < bh - 2; py++) {
      const wy = y0 + py;
      for (let px = 2; px < bw - 2; px++) {
        const wx = x0 + px;
        const idx = py * bw + px;
        const p = idx * 4;
        const dR = dRimBuf[idx]!;
        const dF = dFloorBuf[idx]!;

        // Crisp canyon cut at the meadow rim (no wide outer rock halo so it reads as a sunken cut, not a raised hill!)
        const inRim = smoothstep(1.0, 0.93, dR);
        if (inRim <= 0.005) {
          const rimLip = smoothstep(1.04, 0.99, dR) * 0.22;
          if (rimLip > 0.005) {
            // Subtle earthen rim edge right where the grass breaks into the canyon
            dst[p] = Math.round(mix(src[p]!, 132, rimLip));
            dst[p + 1] = Math.round(mix(src[p + 1]!, 122, rimLip));
            dst[p + 2] = Math.round(mix(src[p + 2]!, 88, rimLip));
          }
          continue;
        }

        // 1) Stepped Inner Canyon Escarpment Wall (dark shaded North/NW wall, sunlit South/SE terrace bank)
        const dhx = (depthBuf[idx + 1]! - depthBuf[idx - 1]!) * 28;
        const dhy =
          (depthBuf[(py + 1) * bw + px]! - depthBuf[(py - 1) * bw + px]!) * 28;
        const invLen = 1 / Math.hypot(dhx, dhy, 1);
        const nx = -dhx * invLen;
        const ny = -dhy * invLen;
        const nz = invLen;

        const dot = Math.max(0, nx * -0.65 + ny * -0.65 + nz * 0.38);
        const strata = Math.sin(
          -depthBuf[idx]! * 18 +
            fbm2D(wx * 0.08, wy * 0.08, v.seed + 111, 2) * 3,
        );
        const crevices = fbm2D(wx * 0.18, wy * 0.05, v.seed + 113, 3);
        const depthDarken = 1 - 0.34 * Math.min(1, -depthBuf[idx]!);
        const wallLight =
          (0.24 + dot * 1.18 + (crevices - 0.5) * 0.24 + strata * 0.07) *
          depthDarken;

        // Warm canyon sandstone/earth wall colors (distinct from the cool gray mountain mesas)
        const wallR = Math.min(215, 134 * wallLight);
        const wallG = Math.min(205, 118 * wallLight);
        const wallB = Math.min(185, 92 * wallLight);

        // 2) Recessed Dry Wadi Riverbed Floor (water-carved channel streaks, dark silt & pebble bed)
        const nWallShadow =
          smoothstep(
            0.78,
            1.05,
            dFloorBuf[Math.max(0, py - 18) * bw + Math.max(0, px - 12)]!,
          ) * 0.42;
        // East-west flowing dry riverbed striations
        const streamFlow = fbm2D(
          wx * 0.025,
          wy * 0.11 + Math.sin(wx * 0.018) * 1.5,
          v.seed + 149,
          3,
        );
        const pebbles = fbm2D(wx * 0.18, wy * 0.18, v.seed + 173, 2);
        const floorShade =
          (0.62 + (streamFlow - 0.5) * 0.22 + (pebbles - 0.5) * 0.12) *
          (1 - nWallShadow);

        // Deep earthen-slate wadi riverbed floor
        const floorR = mix(src[p]!, 104, 0.62) * floorShade;
        const floorG = mix(src[p + 1]!, 96, 0.62) * floorShade;
        const floorB = mix(src[p + 2]!, 74, 0.62) * floorShade;

        const inFloor = smoothstep(0.98, 0.82, dF);
        const rimR = mix(src[p]!, wallR, inRim);
        const rimG = mix(src[p + 1]!, wallG, inRim);
        const rimB = mix(src[p + 2]!, wallB, inRim);

        dst[p] = Math.min(
          255,
          Math.max(0, Math.round(mix(rimR, floorR, inFloor))),
        );
        dst[p + 1] = Math.min(
          255,
          Math.max(0, Math.round(mix(rimG, floorG, inFloor))),
        );
        dst[p + 2] = Math.min(
          255,
          Math.max(0, Math.round(mix(rimB, floorB, inFloor))),
        );
      }
    }
    ctx.putImageData(out, 0, 0);
    c.drawImage(patch, x0, y0);
  }
}
