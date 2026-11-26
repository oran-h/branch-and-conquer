import type Phaser from "phaser";
import type { Battlefield } from "@bac/shared";
import meadowUrl from "./verdant-meadow.jpg";
import meadowDetailUrl from "./meadow-detail.jpg";
import pbrGrassLushUrl from "./pbr/grass-lush.jpg";
import pbrGrassSparseUrl from "./pbr/grass-sparse.jpg";
import pbrDirtMudUrl from "./pbr/dirt-mud.jpg";
import pbrGraniteRockUrl from "./pbr/granite-rock.jpg";
import pbrConcreteWornUrl from "./pbr/concrete-worn.jpg";
import { TILE_PIXELS } from "../rendering/metrics";
import { TEAM_COLORS } from "./entity-textures";
import { BATTLEFIELDS, DEFAULT_BATTLEFIELD } from "@bac/content";
import { preloadAlpine } from "./alpine-surface";
import {
  drawCopperSurface,
  preloadCopperSurface,
} from "./copper-spring/surface";
import { drawConvoyRoadNetwork, type RoadRoute } from "./battlefield-roads";
import { drawHeadquartersApron } from "./battlefield-aprons";

const MEADOW = "verdant-meadow";
const MEADOW_DETAIL = "meadow-detail";
const PBR_GRASS_LUSH = "pbr-grass-lush";
const PBR_GRASS_SPARSE = "pbr-grass-sparse";
const PBR_DIRT_MUD = "pbr-dirt-mud";
const PBR_GRANITE_ROCK = "pbr-granite-rock";
const PBR_CONCRETE_WORN = "pbr-concrete-worn";

export function preloadSurface(scene: Phaser.Scene): void {
  preloadCopperSurface(scene);
  scene.load.image(MEADOW, meadowUrl);
  scene.load.image(MEADOW_DETAIL, meadowDetailUrl);
  scene.load.image(PBR_GRASS_LUSH, pbrGrassLushUrl);
  scene.load.image(PBR_GRASS_SPARSE, pbrGrassSparseUrl);
  scene.load.image(PBR_DIRT_MUD, pbrDirtMudUrl);
  scene.load.image(PBR_GRANITE_ROCK, pbrGraniteRockUrl);
  scene.load.image(PBR_CONCRETE_WORN, pbrConcreteWornUrl);
  preloadAlpine(scene);
}

function createTexturedUnderlay(
  scene: Phaser.Scene,
  radius: number,
  innerColor: string,
  outerColor: string,
  textureKey: string,
  texScale: number,
  texAlpha: number,
) {
  const size = Math.ceil(radius * 2);
  const stamp = document.createElement("canvas");
  stamp.width = size;
  stamp.height = size;
  const sc = stamp.getContext("2d")!;
  const g = sc.createRadialGradient(radius, radius, 8, radius, radius, radius);
  g.addColorStop(0, innerColor);
  g.addColorStop(0.65, innerColor);
  g.addColorStop(1, outerColor);
  sc.fillStyle = g;
  sc.fillRect(0, 0, size, size);

  if (scene.textures.exists(textureKey)) {
    const img = scene.textures
      .get(textureKey)
      .getSourceImage() as HTMLImageElement;
    const pat = sc.createPattern(img, "repeat");
    if (pat) {
      pat.setTransform(new DOMMatrix().scale(texScale / img.width));
      sc.save();
      sc.globalCompositeOperation = "source-atop";
      sc.globalAlpha = texAlpha;
      sc.fillStyle = pat;
      sc.fillRect(0, 0, size, size);
      sc.restore();
    }
  }
  return stamp;
}

/**
 * Grounds connected rock outcrops on a rugged dark-earth/gravel scree bed and
 * woodland groves on a deep shaded conifer pine-needle floor so scenery never
 * floats directly on bright meadow grass.
 */
function biomeUnderlays(
  scene: Phaser.Scene,
  c: CanvasRenderingContext2D,
  map: Battlefield,
) {
  const rockRadius = TILE_PIXELS * 1.38;
  const forestRadius = TILE_PIXELS * 1.48;
  const rockStamp = createTexturedUnderlay(
    scene,
    rockRadius,
    "#3c3d37c8",
    "#3c3d3700",
    scene.textures.exists(PBR_GRANITE_ROCK)
      ? PBR_GRANITE_ROCK
      : "copper-spring-cliff",
    170,
    0.58,
  );
  const forestStamp = createTexturedUnderlay(
    scene,
    forestRadius,
    "#1c2715c6",
    "#1c271500",
    scene.textures.exists(PBR_DIRT_MUD) ? PBR_DIRT_MUD : "copper-spring-sand",
    160,
    0.26,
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

function roadNetwork(
  scene: Phaser.Scene,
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

  const routes: RoadRoute[] = [];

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
  routes.push({ path: mainHighway, scale: 1.05, hasMedian: true });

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
  routes.push({ path: northFlank, scale: 0.78, hasMedian: true });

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
  routes.push({ path: southFlank, scale: 0.78, hasMedian: true });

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
    routes.push({ path: spur, scale: 0.58 });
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

  drawConvoyRoadNetwork(scene, c, routes, random, map);
}

/**
 * Traces smooth organic shoreline contours around all aquatic regions (water +
 * bridges) by walking directed boundary edges and rounding corners with
 * quadratic curves — eliminating jagged rectangular tile staircases while
 * keeping exact simulation tile geometry untouched.
 */
function buildOrganicWaterPath(map: Battlefield): Path2D {
  const { width, height } = map;
  const isAquatic = (tx: number, ty: number) => {
    if (tx < 0 || ty < 0 || tx >= width || ty >= height) return false;
    const t = map.terrain[ty * width + tx]!;
    return t === 2 || t === 3;
  };
  const stride = width + 1;
  const nextEdges = new Map<number, number[]>();
  const addEdge = (from: number, to: number) => {
    let list = nextEdges.get(from);
    if (!list) {
      list = [];
      nextEdges.set(from, list);
    }
    list.push(to);
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!isAquatic(x, y)) continue;
      const c00 = y * stride + x;
      const c10 = c00 + 1;
      const c01 = c00 + stride;
      const c11 = c01 + 1;
      if (!isAquatic(x, y - 1)) addEdge(c00, c10);
      if (!isAquatic(x + 1, y)) addEdge(c10, c11);
      if (!isAquatic(x, y + 1)) addEdge(c11, c01);
      if (!isAquatic(x - 1, y)) addEdge(c01, c00);
    }
  }

  const waterPath = new Path2D();
  for (const [start, outs] of nextEdges) {
    while (outs.length > 0) {
      const pts: { x: number; y: number }[] = [];
      let cur = start;
      let guard = 0;
      while (guard++ < width * height * 4) {
        const list = nextEdges.get(cur);
        if (!list || list.length === 0) break;
        const nxt = list.pop()!;
        pts.push({
          x: (cur % stride) * TILE_PIXELS,
          y: Math.floor(cur / stride) * TILE_PIXELS,
        });
        cur = nxt;
        if (cur === start) break;
      }
      if (pts.length < 3) continue;
      const last = pts[pts.length - 1]!;
      const first = pts[0]!;
      waterPath.moveTo((last.x + first.x) / 2, (last.y + first.y) / 2);
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i]!;
        const n = pts[(i + 1) % pts.length]!;
        waterPath.quadraticCurveTo(p.x, p.y, (p.x + n.x) / 2, (p.y + n.y) / 2);
      }
      waterPath.closePath();
    }
  }
  return waterPath;
}

function waterAndBridges(
  scene: Phaser.Scene,
  c: CanvasRenderingContext2D,
  random: () => number,
  map: Battlefield,
) {
  const tileAt = (tx: number, ty: number) =>
    tx < 0 || ty < 0 || tx >= map.width || ty >= map.height
      ? -1
      : map.terrain[ty * map.width + tx]!;

  const waterPath = buildOrganicWaterPath(map);
  const width = map.width * TILE_PIXELS;
  const height = map.height * TILE_PIXELS;

  c.save();
  c.lineJoin = "round";
  c.lineCap = "round";

  const isCoastal = map.id === "tidal-reach";

  // Pass 1: Organic wet-mud riverbanks or warm coastal sand/shingle beach collar
  if (isCoastal) {
    c.strokeStyle = "rgba(188, 170, 128, 0.72)";
    c.lineWidth = 34;
    c.stroke(waterPath);
    c.strokeStyle = "rgba(118, 108, 82, 0.78)";
    c.lineWidth = 14;
    c.stroke(waterPath);
  } else {
    if (scene.textures.exists(PBR_DIRT_MUD)) {
      const img = scene.textures
        .get(PBR_DIRT_MUD)
        .getSourceImage() as HTMLImageElement;
      const pat = c.createPattern(img, "repeat");
      if (pat) {
        pat.setTransform(new DOMMatrix().scale(190 / img.width));
        c.save();
        c.strokeStyle = pat;
        c.lineWidth = 30;
        c.globalAlpha = 0.72;
        c.stroke(waterPath);
        c.restore();
      }
    }
    c.strokeStyle = "rgba(54, 48, 34, 0.78)";
    c.lineWidth = 14;
    c.stroke(waterPath);
  }

  // Pass 2: Deep natural river or coastal ocean water fill clipped cleanly inside the smoothed contour
  const waterGrad = c.createLinearGradient(0, 0, width, height);
  if (isCoastal) {
    waterGrad.addColorStop(0, "#0b3145");
    waterGrad.addColorStop(0.5, "#124c66");
    waterGrad.addColorStop(1, "#08283a");
  } else {
    waterGrad.addColorStop(0, "#174659");
    waterGrad.addColorStop(0.5, "#1b556b");
    waterGrad.addColorStop(1, "#123a4c");
  }
  c.fillStyle = waterGrad;
  c.fill(waterPath);

  // Pass 3: Coastal turquoise shallows, shoreline foam & subtle sunlight ripples
  c.save();
  c.clip(waterPath);
  if (isCoastal) {
    c.strokeStyle = "rgba(38, 128, 148, 0.52)";
    c.lineWidth = 42;
    c.stroke(waterPath);
    c.strokeStyle = "rgba(76, 170, 178, 0.62)";
    c.lineWidth = 20;
    c.stroke(waterPath);
    c.strokeStyle = "rgba(210, 238, 236, 0.56)";
    c.lineWidth = 4;
    c.stroke(waterPath);
  } else {
    c.strokeStyle = "rgba(56, 134, 146, 0.62)";
    c.lineWidth = 18;
    c.stroke(waterPath);
    c.strokeStyle = "rgba(156, 198, 192, 0.42)";
    c.lineWidth = 3;
    c.stroke(waterPath);
  }

  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      if (tileAt(x, y) !== 2) continue;
      const px = x * TILE_PIXELS;
      const py = y * TILE_PIXELS;
      if (random() < 0.65) {
        c.fillStyle = "rgba(146, 212, 228, 0.2)";
        c.beginPath();
        c.ellipse(
          px + 8 + random() * 18,
          py + 8 + random() * 18,
          7 + random() * 9,
          1.4,
          -0.25,
          0,
          Math.PI * 2,
        );
        c.fill();
      }
      if (random() < 0.4) {
        c.fillStyle = "rgba(8, 28, 40, 0.28)";
        c.beginPath();
        c.ellipse(
          px + 6 + random() * 20,
          py + 12 + random() * 16,
          6 + random() * 8,
          1.5,
          -0.25,
          0,
          Math.PI * 2,
        );
        c.fill();
      }
    }
  }

  // Pass 4: Water cast shadows under bridges
  c.fillStyle = "rgba(7, 22, 32, 0.46)";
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
  c.restore();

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
): void {
  if (map.id === "copper-spring") {
    drawCopperSurface(scene, c, random, map);
    for (const team of [0, 1] as const) {
      const [x, y] = BATTLEFIELDS[map.id].headquarters[team];
      const hx = (x + 0.5) * TILE_PIXELS;
      const hy = (y + 0.5) * TILE_PIXELS;
      armyYard(c, hx, hy, team);
      drawHeadquartersApron(scene, c, hx, hy, team, "copper");
    }
    return;
  }
  const width = map.width * TILE_PIXELS;
  const height = map.height * TILE_PIXELS;
  const battlefieldId = map.id ?? DEFAULT_BATTLEFIELD;
  // Verdant Divide uses our full 3D PBR backdrop baked directly by tools/render-studio/
  // (2K PBR grass, roads, granite cliffs, depth-aware river, 3D PBR bridges, organic mud, and HQ aprons).
  if (battlefieldId === "verdant-divide" && scene.textures.exists(MEADOW)) {
    c.drawImage(
      scene.textures.get(MEADOW).getSourceImage() as HTMLImageElement,
      0,
      0,
      width,
      height,
    );
    return;
  }

  // Procedural / future maps (e.g. Random Map): grounded v5 PBR tile splatting
  c.fillStyle = "#4f622c";
  c.fillRect(0, 0, width, height);

  // Dual-scale non-tiling blend of pre-lit PBR lush grass + rotated sparse grass
  if (scene.textures.exists(PBR_GRASS_LUSH)) {
    const lush = scene.textures
      .get(PBR_GRASS_LUSH)
      .getSourceImage() as HTMLImageElement;
    const pat1 = c.createPattern(lush, "repeat");
    if (pat1) {
      pat1.setTransform(new DOMMatrix().scale(220 / lush.width));
      c.fillStyle = pat1;
      c.fillRect(0, 0, width, height);
    }
  }
  if (scene.textures.exists(PBR_GRASS_SPARSE)) {
    const sparse = scene.textures
      .get(PBR_GRASS_SPARSE)
      .getSourceImage() as HTMLImageElement;
    const pat2 = c.createPattern(sparse, "repeat");
    if (pat2) {
      // Rotated non-aligned scale eliminates repeating tile grid artifacts
      pat2.setTransform(new DOMMatrix().rotate(34).scale(320 / sparse.width));
      c.save();
      c.globalAlpha = 0.42;
      c.fillStyle = pat2;
      c.fillRect(0, 0, width, height);
      c.restore();
    }
  }
  // Gentle macro sunlit golden-olive crests vs shaded meadow troughs (matches v5!)
  for (let i = 0; i < 56; i++) {
    const bx = random() * width;
    const by = random() * height;
    const r = 110 + random() * 210;
    const warm = random() < 0.54;
    const grad = c.createRadialGradient(bx, by, 14, bx, by, r);
    grad.addColorStop(
      0,
      warm ? "rgba(138, 134, 68, 0.22)" : "rgba(32, 48, 22, 0.22)",
    );
    grad.addColorStop(1, "rgba(0, 0, 0, 0)");
    c.fillStyle = grad;
    c.fillRect(bx - r, by - r, r * 2, r * 2);
  }

  biomeUnderlays(scene, c, map);
  topographyRelief(c, map, scene);
  if (map.id === "tidal-reach") {
    for (const team of [0, 1] as const) {
      const [x, y] = BATTLEFIELDS[map.id].headquarters[team];
      drawHeadquartersApron(
        scene,
        c,
        (x + 0.5) * TILE_PIXELS,
        (y + 0.5) * TILE_PIXELS,
        team,
        "tidal",
      );
    }
    // Paint water last so coastal yards stop at the shoreline.
    waterAndBridges(scene, c, random, map);
    return;
  }
  if (battlefieldId === "verdant-divide") roadNetwork(scene, c, random, map);
  waterAndBridges(scene, c, random, map);
  for (const team of [0, 1] as const) {
    const [x, y] = BATTLEFIELDS[battlefieldId].headquarters[team];
    drawHeadquartersApron(
      scene,
      c,
      (x + 0.5) * TILE_PIXELS,
      (y + 0.5) * TILE_PIXELS,
      team,
    );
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
 * Renders flat-topped elevated plateaus/mesas (+1) with a textured 2.5D granite
 * cliff escarpment and sunlit highland grass crown, and sunken wadi depressions
 * (-1) with stepped recessed canyon walls.
 */
export function topographyRelief(
  c: CanvasRenderingContext2D,
  map: Battlefield,
  scene?: Phaser.Scene,
): void {
  const { width, height, elevation } = map;
  if (!elevation) return;

  // Sample pre-lit fractured grey-granite stone pixels for tactile 2.5D cliff faces
  let cliffPixels: Uint8ClampedArray | null = null;
  const cliffTexSize = 256;
  const cliffKey = scene?.textures.exists(PBR_GRANITE_ROCK)
    ? PBR_GRANITE_ROCK
    : "copper-spring-cliff";
  if (scene?.textures.exists(cliffKey)) {
    const texCanvas = document.createElement("canvas");
    texCanvas.width = cliffTexSize;
    texCanvas.height = cliffTexSize;
    const tc = texCanvas.getContext("2d", { willReadFrequently: true })!;
    tc.drawImage(
      scene.textures.get(cliffKey).getSourceImage() as HTMLImageElement,
      0,
      0,
      cliffTexSize,
      cliffTexSize,
    );
    cliffPixels = tc.getImageData(0, 0, cliffTexSize, cliffTexSize).data;
  }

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

        // NW sun direction (-0.68, -0.64, 0.36) for strong NW highlight vs deep SE cliff shadow
        const dot = Math.max(0, nx * -0.68 + ny * -0.64 + nz * 0.36);
        const crevices = fbm2D(wx * 0.16, wy * 0.16, h.seed + 101, 3);
        const strata = fbm2D(wx * 0.035, wy * 0.24, h.seed + 117, 2);
        // Sample real CC0 fractured stone luminance so cliff faces have sharp rock grain
        let stoneTex = 1.0;
        if (cliffPixels) {
          const tx = (wx * 2) & (cliffTexSize - 1);
          const ty = (wy * 2) & (cliffTexSize - 1);
          const tp = (ty * cliffTexSize + tx) * 4;
          const lum =
            (cliffPixels[tp]! * 0.3 +
              cliffPixels[tp + 1]! * 0.59 +
              cliffPixels[tp + 2]! * 0.11) /
            255;
          stoneTex = 0.52 + lum * 0.96;
        }
        const rockLight =
          (0.46 +
            dot * 0.96 +
            (crevices - 0.5) * 0.34 +
            (strata - 0.5) * 0.24) *
          (0.72 + 0.28 * Math.min(1, hSlopeBuf[idx]!)) *
          stoneTex;

        // Warm weathered olive-granite stone harmonized with moss-rocks outcrops
        const rockR = Math.min(228, 138 * rockLight);
        const rockG = Math.min(218, 127 * rockLight);
        const rockB = Math.min(194, 101 * rockLight);

        // 2) Sunlit highland grass summit (matches ground biome instead of flat gray blob!)
        const domeTilt =
          ((topCx - wx) / Math.max(40, topRx) +
            (topCy - wy) / Math.max(40, topRy)) *
          0.07;
        const grassWarm = 1.08 + domeTilt;
        let topR = Math.min(255, src[p]! * grassWarm + 8);
        let topG = Math.min(255, src[p + 1]! * grassWarm + 6);
        let topB = Math.min(255, src[p + 2]! * (grassWarm - 0.03));

        // Sharp fractured granite escarpment rim lip where highland grass drops off
        const rimBand = smoothstep(0.76, 0.91, dT) * smoothstep(1.03, 0.91, dT);
        const rimLit = (dot > 0.34 ? 1.28 : 0.72) * stoneTex;
        topR = mix(topR, Math.min(230, 152 * rimLit), rimBand * 0.84);
        topG = mix(topG, Math.min(224, 146 * rimLit), rimBand * 0.84);
        topB = mix(topB, Math.min(206, 124 * rimLit), rimBand * 0.84);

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
