import type Phaser from "phaser";
import type { Battlefield } from "@bac/shared";
import { COPPER_MESA, TERRAIN_ROCK, TERRAIN_WATER } from "@bac/content";
import { TILE_PIXELS as TILE } from "../../rendering/metrics";
import cliffUrl from "./cliff-side.jpg";
import sandUrl from "./sand-01.jpg";

const SAND = "copper-spring-sand";
const CLIFF = "copper-spring-cliff";

export function preloadCopperSurface(scene: Phaser.Scene): void {
  scene.load.image(SAND, sandUrl);
  scene.load.image(CLIFF, cliffUrl);
}

function pattern(
  scene: Phaser.Scene,
  c: CanvasRenderingContext2D,
  key: string,
  repeat: number,
): CanvasPattern | null {
  if (!scene.textures.exists(key)) return null;
  const image = scene.textures.get(key).getSourceImage() as HTMLImageElement;
  const result = c.createPattern(image, "repeat");
  result?.setTransform(new DOMMatrix().scale(repeat / image.width));
  return result;
}

function polygon(points: readonly (readonly [number, number])[]): Path2D {
  const path = new Path2D();
  for (const [x, y] of points) path.lineTo(x, y);
  path.closePath();
  return path;
}

/** The shelf and its two traversable ends share the same coordinates as the blocked rim. */
function drawShelf(
  c: CanvasRenderingContext2D,
  sand: CanvasPattern | null,
): void {
  const { left, right, northRim, southRim, rampTop, rampBottom } = COPPER_MESA;
  const low = left * TILE;
  const rampEnd = (right + 1.85) * TILE;
  const rampNorth = rampTop * TILE;
  const rampSouth = (rampBottom + 1) * TILE;
  const rimPoints = (rim: readonly number[], offset: number) =>
    rim.map(
      (row, column) =>
        [(left + column + 0.5) * TILE, (row + offset) * TILE] as const,
    );
  const shelf = polygon([
    [low - TILE, rampNorth + 15],
    ...rimPoints(northRim, 0.65),
    [rampEnd, rampNorth + 22],
    [rampEnd - 9, rampSouth - 21],
    ...rimPoints(southRim, 0.3).reverse(),
    [low - TILE, rampSouth - 15],
  ]);
  const shade = c.createLinearGradient(low - TILE, 0, rampEnd, 0);
  shade.addColorStop(0, "#c59060");
  shade.addColorStop(0.09, "#a96042");
  shade.addColorStop(0.23, "#e9ba84");
  shade.addColorStop(0.71, "#dfab75");
  shade.addColorStop(1, "#c59060");
  c.fillStyle = shade;
  c.fill(shelf);
  if (sand) {
    c.save();
    c.globalAlpha = 0.75;
    c.globalCompositeOperation = "soft-light";
    c.fillStyle = sand;
    c.fill(shelf);
    c.restore();
  }
  c.save();
  c.clip(shelf);
  const rampEdge = c.createLinearGradient(low - TILE, 0, low, 0);
  rampEdge.addColorStop(0, "#c59060");
  rampEdge.addColorStop(1, "#c5906000");
  c.fillStyle = rampEdge;
  c.fillRect(low - TILE, rampNorth, TILE, rampSouth - rampNorth);
  // Contours across the wide entrance make the grade readable from overhead.
  for (let i = 0; i < 5; i++) {
    const x = low - 24 + i * 17;
    c.beginPath();
    c.moveTo(x - 10, rampNorth);
    c.quadraticCurveTo(x + 13, (rampNorth + rampSouth) / 2, x, rampSouth);
    c.strokeStyle = i % 2 === 0 ? "#ffe2ae46" : "#75422e31";
    c.lineWidth = 2;
    c.stroke();
  }
  c.restore();
}

function drawCliffs(
  c: CanvasRenderingContext2D,
  map: Battlefield,
  rock: CanvasPattern | null,
  random: () => number,
): void {
  const faces = new Path2D();
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      if (map.terrain[y * map.width + x] !== TERRAIN_ROCK) continue;
      const left = x * TILE;
      const right = left + TILE;
      const top = y * TILE;
      const ridge = (edge: number) => top + 9 + 8 * Math.sin(edge * 7.4 + y);
      const foot = (edge: number) => top + 38 + 7 * Math.cos(edge * 8 + y);
      const upperLeft = ridge(x);
      const upperRight = ridge(x + 1);
      const lowerLeft = foot(x);
      const lowerRight = foot(x + 1);
      const edge = polygon([
        [left, upperLeft],
        [left + TILE * 0.57, top + 6 + 10 * random()],
        [right, upperRight],
        [right, lowerRight],
        [left + TILE * 0.53, top + 37 + 7 * random()],
        [left, lowerLeft],
      ]);
      faces.addPath(edge);
      c.save();
      // Unified NW->SE cast shadow matching 42° PBR sunlight
      c.shadowColor = "#3a191494";
      c.shadowOffsetX = 8;
      c.shadowOffsetY = 12;
      c.shadowBlur = 16;
      const faceShade = c.createLinearGradient(left, top, right, top + TILE);
      faceShade.addColorStop(0, random() > 0.5 ? "#d1845c" : "#c0734f");
      faceShade.addColorStop(0.55, "#8d4b37");
      faceShade.addColorStop(1, "#572b23");
      c.fillStyle = faceShade;
      c.fill(edge);
      c.restore();

      c.save();
      c.clip(edge);
      for (let band = 0; band < 4; band++) {
        const fraction = band / 4;
        const a = upperLeft + (lowerLeft - upperLeft) * fraction;
        const b = upperRight + (lowerRight - upperRight) * fraction;
        c.beginPath();
        c.moveTo(left, a);
        c.lineTo(left + TILE * 0.62, (a + b) / 2 - 2 - random() * 4);
        c.lineTo(right, b);
        c.strokeStyle = band % 2 === 0 ? "#efb77c5e" : "#592b235e";
        c.lineWidth = 1.5 + fraction;
        c.stroke();
      }
      c.restore();

      const cap = polygon([
        [left, upperLeft],
        [left, upperLeft - 7],
        [left + TILE * 0.53, top + 1 + 6 * random()],
        [right, upperRight - 7],
        [right, upperRight],
        [left + TILE * 0.6, top + 11],
      ]);
      c.fillStyle = random() > 0.4 ? "#e6a774" : "#d49163";
      c.fill(cap);
      // Sunlit NW rim highlight along the sandstone mesa cap
      c.strokeStyle = "#f7cf9c88";
      c.lineWidth = 1.6;
      c.beginPath();
      c.moveTo(left, upperLeft - 6);
      c.lineTo(left + TILE * 0.53, top + 1 + 6 * random());
      c.lineTo(right, upperRight - 6);
      c.stroke();
    }
  }
  if (rock) {
    c.save();
    c.globalCompositeOperation = "soft-light";
    c.globalAlpha = 0.86;
    c.fillStyle = rock;
    c.fill(faces);
    c.restore();
  }
}

/** Follow the exposed tile edges, rounding only within half a tile of each bend. */
function springOutline(map: Battlefield): Path2D {
  const stride = map.width + 1;
  const edges = new Map<number, number>();
  const isWater = (x: number, y: number) =>
    map.terrain[y * map.width + x] === TERRAIN_WATER;
  for (let y = 1; y < map.height - 1; y++) {
    for (let x = 1; x < map.width - 1; x++) {
      if (!isWater(x, y)) continue;
      const corner = y * stride + x;
      if (!isWater(x, y - 1)) edges.set(corner, corner + 1);
      if (!isWater(x + 1, y)) edges.set(corner + 1, corner + stride + 1);
      if (!isWater(x, y + 1)) edges.set(corner + stride + 1, corner + stride);
      if (!isWater(x - 1, y)) edges.set(corner + stride, corner);
    }
  }
  const shore = new Path2D();
  const start = edges.keys().next().value;
  if (start === undefined) return shore;
  const points: { x: number; y: number }[] = [];
  let node = start;
  do {
    points.push({
      x: (node % stride) * TILE,
      y: Math.floor(node / stride) * TILE,
    });
    node = edges.get(node) ?? start;
  } while (node !== start);
  const last = points.at(-1)!;
  const first = points[0]!;
  shore.moveTo((last.x + first.x) / 2, (last.y + first.y) / 2);
  points.forEach((point, index) => {
    const next = points[(index + 1) % points.length]!;
    shore.quadraticCurveTo(
      point.x,
      point.y,
      (point.x + next.x) / 2,
      (point.y + next.y) / 2,
    );
  });
  shore.closePath();
  return shore;
}

function drawSpring(
  c: CanvasRenderingContext2D,
  map: Battlefield,
  random: () => number,
): void {
  const pool = springOutline(map);
  const cx = (map.width * TILE) / 2;
  const cy = (map.height * TILE) / 2;
  c.save();
  c.lineCap = "round";
  c.lineWidth = 34;
  c.strokeStyle = "#e3b781ad";
  c.stroke(pool);
  c.lineWidth = 15;
  c.strokeStyle = "#956c42aa";
  c.stroke(pool);
  const water = c.createRadialGradient(cx, cy, 10, cx, cy, TILE * 5.8);
  water.addColorStop(0, "#075662");
  water.addColorStop(0.52, "#147d87");
  water.addColorStop(1, "#62c4b0");
  c.fillStyle = water;
  c.fill(pool);
  c.clip(pool);
  c.lineWidth = 22;
  c.strokeStyle = "#77d3b18c";
  c.stroke(pool);
  c.lineWidth = 2;
  c.strokeStyle = "#b9e7c5b3";
  c.stroke(pool);
  for (let i = 0; i < 130; i++) {
    const x = cx + (random() - 0.5) * TILE * 12;
    const y = cy + (random() - 0.5) * TILE * 8;
    const length = 7 + random() * 42;
    c.beginPath();
    c.moveTo(x, y);
    c.quadraticCurveTo(x + length / 2, y - 4, x + length, y);
    c.lineWidth = 0.5 + random() * 1.4;
    c.strokeStyle = "#b2f2d12f";
    c.stroke();
  }
  c.restore();
}

function drawPalm(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
): void {
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  c.fillStyle = "#46291845";
  c.beginPath();
  c.ellipse(12, 3, 22, 7, 0.38, 0, Math.PI * 2);
  c.fill();
  c.beginPath();
  c.moveTo(0, 4);
  c.quadraticCurveTo(-3, -15, 2, -29);
  c.lineWidth = 4;
  c.strokeStyle = "#755237";
  c.stroke();
  for (let i = 0; i < 8; i++) {
    c.save();
    c.translate(2, -29);
    c.rotate((i * Math.PI) / 4);
    const frond = polygon([
      [0, 0],
      [10, -6],
      [20, -5],
      [29, 5],
      [13, 0],
    ]);
    c.fillStyle = ["#234536", "#456b43", "#567448"][i % 3]!;
    c.fill(frond);
    c.restore();
  }
  c.restore();
}

export function drawCopperSurface(
  scene: Phaser.Scene,
  c: CanvasRenderingContext2D,
  random: () => number,
  map: Battlefield,
): void {
  const width = map.width * TILE;
  const height = map.height * TILE;
  const sand = pattern(scene, c, SAND, 370);
  const rock = pattern(scene, c, CLIFF, 275);
  const ground = c.createLinearGradient(0, 0, width, height);
  ground.addColorStop(0, "#d9a575");
  ground.addColorStop(0.48, "#c59060");
  ground.addColorStop(1, "#d6a275");
  c.fillStyle = ground;
  c.fillRect(0, 0, width, height);
  if (sand) {
    c.save();
    c.globalCompositeOperation = "soft-light";
    c.globalAlpha = 0.85;
    c.fillStyle = sand;
    c.fillRect(0, 0, width, height);
    c.restore();
  }
  // Broad shading makes the flat sand read as dunes without suggesting collision.
  for (let i = 0; i < 45; i++) {
    const x = random() * width;
    const y = random() * height;
    const radius = 45 + random() * 140;
    c.save();
    c.translate(x, y);
    c.rotate(-0.42);
    c.scale(1, 0.31);
    const dune = c.createRadialGradient(0, 0, 0, 0, 0, radius);
    dune.addColorStop(0, i % 2 ? "#ffe0b247" : "#62372c25");
    dune.addColorStop(1, "#0000");
    c.fillStyle = dune;
    c.fillRect(-radius, -radius, radius * 2, radius * 2);
    c.restore();
  }
  drawShelf(c, sand);
  c.save();
  c.translate(width, height);
  c.rotate(Math.PI);
  drawShelf(c, sand);
  c.restore();
  drawCliffs(c, map, rock, random);
  drawSpring(c, map, random);
  drawPalm(c, 14.6 * TILE, 10.7 * TILE, 1);
  drawPalm(c, 13.8 * TILE, 11.1 * TILE, 0.73);
  drawPalm(c, 25.3 * TILE, 16.7 * TILE, 1.02);
  drawPalm(c, 26.1 * TILE, 16.5 * TILE, 0.73);
}
