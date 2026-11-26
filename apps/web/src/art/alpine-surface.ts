import type Phaser from "phaser";
import type { Battlefield, Point } from "@bac/shared";
import { BATTLEFIELDS } from "@bac/content";
import { TILE_PIXELS as tile, WORLD_TO_SCREEN } from "../rendering/metrics";
import { drawHeadquartersApron } from "./battlefield-aprons";
import snowUrl from "./alpine-assets/snow-02.jpg";
import rocksUrl from "./alpine-assets/rocks.png";
import pinesUrl from "./alpine-assets/pines.png";
import stationUrl from "./alpine-assets/station.png";
import towerUrl from "./alpine-assets/tower.png";
import gondolaUrl from "./alpine-assets/gondola.png";

export const ALPINE_ART = {
  snow: "alpine-snow",
  rocks: "alpine-rocks",
  pines: "alpine-pines",
  station: "alpine-station",
  tower: "alpine-tower",
  gondola: "alpine-gondola",
} as const;

export function preloadAlpine(scene: Phaser.Scene): void {
  const frame = { frameWidth: 256, frameHeight: 256 };
  scene.load.image(ALPINE_ART.snow, snowUrl);
  scene.load.spritesheet(ALPINE_ART.rocks, rocksUrl, frame);
  scene.load.spritesheet(ALPINE_ART.pines, pinesUrl, frame);
  scene.load.spritesheet(ALPINE_ART.station, stationUrl, frame);
  scene.load.image(ALPINE_ART.tower, towerUrl);
  scene.load.image(ALPINE_ART.gondola, gondolaUrl);
}

export function alpineLake(map: Battlefield, x: number, y: number): boolean {
  return (
    x >= 0 &&
    y >= 0 &&
    x < map.width &&
    y < map.height &&
    map.terrain[y * map.width + x] === 2
  );
}

/** Trace the connected shoreline of the lake cells, then soften tile corners. */
function shoreline(map: Battlefield): { shore: Point[]; path: Path2D } {
  const edges = new Map<string, Point>();
  const key = ({ x, y }: Point) => `${x},${y}`;
  let first: Point | undefined;
  const edge = (x: number, y: number, nextX: number, nextY: number) => {
    const start = { x: x * tile, y: y * tile };
    first ??= start;
    edges.set(key(start), { x: nextX * tile, y: nextY * tile });
  };
  for (let y = 0; y < map.height; y++)
    for (let x = 0; x < map.width; x++) {
      if (!alpineLake(map, x, y)) continue;
      if (!alpineLake(map, x, y - 1)) edge(x, y, x + 1, y);
      if (!alpineLake(map, x + 1, y)) edge(x + 1, y, x + 1, y + 1);
      if (!alpineLake(map, x, y + 1)) edge(x + 1, y + 1, x, y + 1);
      if (!alpineLake(map, x - 1, y)) edge(x, y + 1, x, y);
    }
  const shore: Point[] = [];
  const path = new Path2D();
  for (let p = first; p; p = edges.get(key(p))) {
    if (shore.length && key(p) === key(first!)) break;
    shore.push(p);
    if (shore.length === edges.size) break;
  }
  if (!shore.length) return { shore, path };
  // Round the stepped grid silhouette without drifting off its terrain
  // footprint. The cracks below still use the real shoreline as anchors.
  let rounded = shore;
  for (let pass = 0; pass < 3; pass++)
    rounded = rounded.flatMap((point, i) => {
      const next = rounded[(i + 1) % rounded.length]!;
      return [0.25, 0.75].map((t) => ({
        x: point.x + (next.x - point.x) * t,
        y: point.y + (next.y - point.y) * t,
      }));
    });
  path.moveTo(rounded[0]!.x, rounded[0]!.y);
  for (const point of rounded.slice(1)) path.lineTo(point.x, point.y);
  path.closePath();
  return { shore, path };
}

function drawSnow(
  scene: Phaser.Scene,
  c: CanvasRenderingContext2D,
  random: () => number,
  width: number,
  height: number,
) {
  const sky = c.createLinearGradient(0, 0, width, height);
  sky.addColorStop(0, "#ccdbe4");
  sky.addColorStop(0.38, "#f5f5f2");
  sky.addColorStop(0.74, "#e4ebee");
  sky.addColorStop(1, "#bccfdb");
  c.fillStyle = sky;
  c.fillRect(0, 0, width, height);
  if (scene.textures.exists(ALPINE_ART.snow)) {
    const source = scene.textures.get(ALPINE_ART.snow).getSourceImage();
    if (source instanceof HTMLImageElement) {
      const pattern = c.createPattern(source, "repeat");
      if (pattern) {
        pattern.setTransform(new DOMMatrix().scale(0.62));
        c.save();
        c.globalCompositeOperation = "multiply";
        c.globalAlpha = 0.48;
        c.fillStyle = pattern;
        c.fillRect(0, 0, width, height);
        c.restore();
      }
    }
  }
  // Broad NW-sunlit snow crests and crisp cool-cerulean SE drift shadows.
  for (let i = 0; i < 70; i++) {
    c.save();
    const x = random() * width;
    const y = random() * height;
    const radius = 17 + random() * 105;
    c.translate(x, y);
    c.rotate(-0.32);
    c.scale(1, 0.24 + random() * 0.24);
    const shade = c.createRadialGradient(0, 0, 0, 0, 0, radius);
    shade.addColorStop(0, random() < 0.42 ? "#ffffffa4" : "#3a698640");
    shade.addColorStop(1, "#b0c7d900");
    c.fillStyle = shade;
    c.fillRect(-radius, -radius, radius * 2, radius * 2);
    c.restore();
  }
}

function packedRoutes(c: CanvasRenderingContext2D) {
  const north = new Path2D();
  north.moveTo(6.5 * tile, 20.5 * tile);
  north.bezierCurveTo(
    9 * tile,
    18 * tile,
    8 * tile,
    12.6 * tile,
    11 * tile,
    9 * tile,
  );
  north.bezierCurveTo(
    15 * tile,
    3.4 * tile,
    25.2 * tile,
    4.8 * tile,
    29 * tile,
    7 * tile,
  );
  north.quadraticCurveTo(31 * tile, 8.1 * tile, 33.5 * tile, 7.5 * tile);
  const south = new Path2D();
  south.moveTo(6.5 * tile, 20.5 * tile);
  south.bezierCurveTo(
    10 * tile,
    19.5 * tile,
    12 * tile,
    23 * tile,
    18 * tile,
    22 * tile,
  );
  south.bezierCurveTo(
    24 * tile,
    22 * tile,
    28 * tile,
    18.6 * tile,
    30 * tile,
    16 * tile,
  );
  south.quadraticCurveTo(31.7 * tile, 12.5 * tile, 33.5 * tile, 7.5 * tile);
  c.save();
  c.lineCap = "round";
  for (const route of [north, south]) {
    for (const [width, color] of [
      [100, "#84969c17"],
      [82, "#b7b9b233"],
      [64, "#9e9d994b"],
      [48, "#cfc8b88f"],
    ] as const) {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.stroke(route);
    }
    for (const offset of [-13, 13]) {
      c.save();
      c.translate(0, offset);
      c.strokeStyle = "#616f7051";
      c.lineWidth = 3.4;
      c.stroke(route);
      c.translate(0, 2);
      c.setLineDash([3, 6, 9, 5]);
      c.strokeStyle = "#ede9df7d";
      c.lineWidth = 1;
      c.stroke(route);
      c.restore();
    }
  }
  c.restore();
}

function lake(
  c: CanvasRenderingContext2D,
  map: Battlefield,
  random: () => number,
) {
  const { shore, path } = shoreline(map);
  if (!shore.length) return;
  const minX = Math.min(...shore.map(({ x }) => x));
  const maxX = Math.max(...shore.map(({ x }) => x));
  const minY = Math.min(...shore.map(({ y }) => y));
  const maxY = Math.max(...shore.map(({ y }) => y));
  const center = { x: (maxX + minX) / 2, y: (maxY + minY) / 2 };
  c.save();
  c.lineJoin = "round";
  // Crisp sunlit glacial rim bevel matching unified NW->SE sunlight
  c.strokeStyle = "#f2fbffaa";
  c.lineWidth = 7;
  c.stroke(path);
  c.strokeStyle = "#5a82989e";
  c.lineWidth = 3.5;
  c.stroke(path);
  c.clip(path);
  const deep = c.createLinearGradient(minX, minY, maxX, maxY);
  deep.addColorStop(0, "#46b0ba");
  deep.addColorStop(0.48, "#145c74");
  deep.addColorStop(1, "#032f48");
  c.fillStyle = deep;
  c.fill(path);
  c.save();
  c.scale(1, 0.7);
  const shallows = c.createRadialGradient(
    minX + 60,
    (maxY - 36) / 0.7,
    12,
    minX + 60,
    (maxY - 36) / 0.7,
    335,
  );
  shallows.addColorStop(0, "#7dc4a7bb");
  shallows.addColorStop(1, "#4c9a9100");
  c.fillStyle = shallows;
  c.fillRect(minX, minY / 0.7, maxX - minX, (maxY - minY) / 0.7);
  c.restore();
  // Thin nested translucent strokes taper into the lake instead of
  // producing hard depth contours. Individual plates break the ice edge.
  c.strokeStyle = "#b7e7d70d";
  for (let width = 128; width >= 6; width -= 6) {
    c.lineWidth = width;
    c.stroke(path);
  }
  // Subtle broken wind marks stay within the actual water polygon.
  for (let i = 0; i < 1500; i++) {
    const x = minX + random() * (maxX - minX);
    const y = minY + random() * (maxY - minY);
    const span = 2 + random() * 27;
    c.strokeStyle = random() < 0.7 ? "#9fe8df19" : "#083b5816";
    c.lineWidth = 0.4 + random() * 0.85;
    c.beginPath();
    c.moveTo(x, y);
    c.quadraticCurveTo(x + span * 0.45, y - 1.8, x + span, y + 1);
    c.stroke();
  }
  const reach = (point: Point, depth: number): Point => {
    const dx = center.x - point.x,
      dy = center.y - point.y;
    const length = Math.hypot(dx, dy);
    return {
      x: point.x + (dx / length) * depth,
      y: point.y + (dy / length) * depth,
    };
  };
  let lastInterior: Point | undefined;
  for (let i = 0; i < shore.length; i++) {
    const start = shore[i]!;
    const end = shore[(i + 1) % shore.length]!;
    const anchor = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    const elbow = reach(anchor, 7 + random() * 10);
    const interior = reach(anchor, 16 + random() * 21);
    interior.x += (random() - 0.5) * 19;
    interior.y += (random() - 0.5) * 13;
    if (lastInterior && i % 4 !== 1) {
      c.fillStyle = random() > 0.6 ? "#e0efec73" : "#d3f4f637";
      const plate = new Path2D();
      plate.moveTo(start.x, start.y);
      plate.lineTo(anchor.x, anchor.y);
      plate.lineTo(elbow.x, elbow.y);
      plate.lineTo(interior.x, interior.y);
      plate.lineTo(lastInterior.x, lastInterior.y);
      plate.closePath();
      c.fill(plate);
    }
    c.lineWidth = 0.6 + random() * 0.7;
    c.strokeStyle = "#f2f9f396";
    c.beginPath();
    c.moveTo(anchor.x, anchor.y);
    c.lineTo(elbow.x, elbow.y);
    c.lineTo(interior.x, interior.y);
    if (lastInterior && random() > 0.24)
      c.lineTo(lastInterior.x, lastInterior.y);
    lastInterior = interior;
    c.stroke();
  }
  c.restore();
}

/** A thin inlet from the snowfields feeds the north end of the alpine lake. */
function spring(c: CanvasRenderingContext2D) {
  const flow = new Path2D();
  flow.moveTo(21.4 * tile, 6.65 * tile);
  flow.bezierCurveTo(
    20.3 * tile,
    7.3 * tile,
    21.4 * tile,
    7.8 * tile,
    20.7 * tile,
    8.3 * tile,
  );
  flow.quadraticCurveTo(20.3 * tile, 8.65 * tile, 20.1 * tile, 9.7 * tile);
  c.save();
  c.lineCap = "round";
  for (const [width, color] of [
    [13, "#a3bfcb99"],
    [8, "#6d9fa9ad"],
    [5, "#b7e0dcbf"],
    [1.5, "#f2fcf8de"],
  ] as const) {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke(flow);
  }
  c.restore();
}

function stationApron(c: CanvasRenderingContext2D, p: Point) {
  const x = p.x * WORLD_TO_SCREEN;
  const y = p.y * WORLD_TO_SCREEN;
  c.save();
  c.translate(x, y);
  c.rotate(-0.42);
  c.shadowColor = "#213d5599";
  c.shadowBlur = 15;
  c.shadowOffsetY = 4;
  c.fillStyle = "#4d616c";
  c.fillRect(-32, -20, 64, 40);
  c.shadowBlur = 0;
  c.shadowOffsetY = 0;
  c.fillStyle = "#7a8b91";
  c.fillRect(-28, -17, 56, 34);
  c.strokeStyle = "#d9b56c";
  c.lineWidth = 2;
  c.strokeRect(-24, -13, 48, 26);
  c.setLineDash([3, 4]);
  c.strokeStyle = "#eef0db";
  c.strokeRect(-18, -8, 36, 16);
  c.restore();
}

export function drawAlpineSurface(
  scene: Phaser.Scene,
  c: CanvasRenderingContext2D,
  random: () => number,
  map: Battlefield,
): void {
  drawSnow(scene, c, random, map.width * tile, map.height * tile);
  packedRoutes(c);
  lake(c, map, random);
  spring(c);
  for (const team of [0, 1] as const) {
    const [x, y] = BATTLEFIELDS["alpine-spring"].headquarters[team];
    drawHeadquartersApron(
      scene,
      c,
      (x + 0.5) * tile,
      (y + 0.5) * tile,
      team,
      "alpine",
    );
  }
  for (const station of map.cableCar?.stations ?? []) stationApron(c, station);
}
