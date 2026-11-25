import type Phaser from "phaser";
import type { Battlefield } from "@bac/shared";
import { TILE_PIXELS } from "../rendering/metrics";

/**
 * Renders the convoy road network as a texture-masked terrain splat rather than
 * flat vector lines: an organic dusty verge, real gravel/dirt texture masked
 * with ragged grass-tuft edges, dual wide soft-edged armored wheel tracks, and
 * a broken grassy median strip down the center of the main highway.
 */
export interface RoadRoute {
  path: Path2D;
  scale: number;
  /** True for the main convoy highway (draws a broken grassy center median). */
  hasMedian?: boolean;
}

function makeDirtCanvas(
  scene: Phaser.Scene,
  width: number,
  height: number,
  tint: string,
  grainAlpha: number,
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext("2d")!;
  g.fillStyle = tint;
  g.fillRect(0, 0, width, height);

  const dirtKey = scene.textures.exists("pbr-dirt-mud")
    ? "pbr-dirt-mud"
    : "copper-spring-sand";
  if (scene.textures.exists(dirtKey)) {
    const img = scene.textures
      .get(dirtKey)
      .getSourceImage() as HTMLImageElement;
    const pat = g.createPattern(img, "repeat");
    if (pat) {
      pat.setTransform(new DOMMatrix().scale(220 / img.width));
      g.save();
      g.globalCompositeOperation =
        dirtKey === "pbr-dirt-mud" ? "source-over" : "soft-light";
      g.globalAlpha = dirtKey === "pbr-dirt-mud" ? 0.94 : grainAlpha;
      g.fillStyle = pat;
      g.fillRect(0, 0, width, height);
      g.restore();
    }
  }
  if (scene.textures.exists("meadow-detail")) {
    const img = scene.textures
      .get("meadow-detail")
      .getSourceImage() as HTMLImageElement;
    const pat = g.createPattern(img, "repeat");
    if (pat) {
      pat.setTransform(new DOMMatrix().scale(160 / img.width));
      g.save();
      g.globalCompositeOperation = "multiply";
      g.globalAlpha = 0.28;
      g.fillStyle = pat;
      g.fillRect(0, 0, width, height);
      g.restore();
    }
  }
  return canvas;
}

export function drawConvoyRoadNetwork(
  scene: Phaser.Scene,
  c: CanvasRenderingContext2D,
  routes: readonly RoadRoute[],
  random: () => number,
  map: Battlefield,
): void {
  const width = map.width * TILE_PIXELS;
  const height = map.height * TILE_PIXELS;

  // Offscreen road mask & splat buffer (logical pixels, drawn once at map setup)
  const maskCanvas = document.createElement("canvas");
  maskCanvas.width = width;
  maskCanvas.height = height;
  const m = maskCanvas.getContext("2d")!;
  m.lineCap = "round";
  m.lineJoin = "round";

  // 1. Soft dusty verge mask
  m.save();
  m.filter = "blur(5px)";
  for (const r of routes) {
    m.strokeStyle = "rgba(0,0,0,0.48)";
    m.lineWidth = 38 * r.scale;
    m.stroke(r.path);
  }
  m.restore();

  // 2. Core packed dirt/gravel bed mask
  m.save();
  m.filter = "blur(2.2px)";
  for (const r of routes) {
    m.strokeStyle = "rgba(0,0,0,0.94)";
    m.lineWidth = 27 * r.scale;
    m.stroke(r.path);
  }
  m.restore();

  // 3. Punch out organic grass-tuft bites along the road shoulders & broken center median
  // so roads read as worn earth carved through the meadow, never constant-width ribbons.
  m.save();
  m.globalCompositeOperation = "destination-out";
  for (const r of routes) {
    if (r.hasMedian) {
      m.filter = "blur(1.4px)";
      m.strokeStyle = "rgba(0,0,0,0.52)";
      m.lineWidth = 6.5 * r.scale;
      m.setLineDash([18, 11, 9, 14, 24, 9]);
      m.stroke(r.path);
      m.setLineDash([]);
    }
  }
  m.restore();

  // Composite real textured packed dirt/gravel through the organic mask
  const dirtTex = makeDirtCanvas(scene, 256, 256, "#887658", 0.85);
  const dirtPat = m.createPattern(dirtTex, "repeat");
  if (dirtPat) {
    m.save();
    m.globalCompositeOperation = "source-in";
    m.fillStyle = dirtPat;
    m.fillRect(0, 0, width, height);
    m.restore();
  }

  c.save();
  c.drawImage(maskCanvas, 0, 0);

  // 4. Dual recessed armored wheel ruts (soft, earthy dark tracks with subtle tread break)
  const rutCanvas = document.createElement("canvas");
  rutCanvas.width = width;
  rutCanvas.height = height;
  const rc = rutCanvas.getContext("2d")!;
  rc.lineCap = "round";
  rc.lineJoin = "round";

  for (const r of routes) {
    const spread = 6.2 * r.scale;
    const rutW = Math.max(2.6, 5.2 * r.scale);
    for (const side of [-1, 1] as const) {
      rc.save();
      rc.translate(side * spread * 0.55, side * spread * 0.72);
      rc.filter = "blur(1.1px)";
      rc.strokeStyle = "rgba(56, 46, 33, 0.56)";
      rc.lineWidth = rutW;
      rc.stroke(r.path);
      rc.filter = "none";
      rc.strokeStyle = "rgba(38, 30, 21, 0.28)";
      rc.lineWidth = Math.max(1.2, 2.0 * r.scale);
      rc.setLineDash([4, 6, 7, 5]);
      rc.stroke(r.path);
      rc.setLineDash([]);
      rc.restore();
    }
    // Sunlit dusty ridge highlight along the upper/left shoulder of the track
    rc.save();
    rc.translate(-spread * 0.45, -spread * 0.55);
    rc.strokeStyle = "rgba(182, 165, 128, 0.18)";
    rc.lineWidth = Math.max(1.5, 2.4 * r.scale);
    rc.stroke(r.path);
    rc.restore();
  }
  c.drawImage(rutCanvas, 0, 0);

  // 5. Loose gravel stones and encroaching grass tufts along the main corridor
  const blueX = 8.5 * TILE_PIXELS;
  const blueY = 37.5 * TILE_PIXELS;
  const redX = 63.5 * TILE_PIXELS;
  const redY = 10.5 * TILE_PIXELS;
  for (let i = 0; i < 420; i++) {
    const t = random();
    const ox = (random() - 0.5) * 44;
    const oy = (random() - 0.5) * 44;
    const x = blueX + (redX - blueX) * t + ox;
    const y = blueY + (redY - blueY) * t + oy;
    if (x < 0 || y < 0 || x >= width || y >= height) continue;
    const tx = Math.floor(x / TILE_PIXELS);
    const ty = Math.floor(y / TILE_PIXELS);
    const tile = map.terrain[ty * map.width + tx];
    if (tile === 2 || tile === 3) continue;
    const edgeDist = Math.hypot(ox, oy);
    if (edgeDist > 13 && random() < 0.65) {
      // Encroaching dry-olive grass tuft breaking the road shoulder
      c.fillStyle = random() < 0.5 ? "#4a5a2c99" : "#3a492388";
      c.beginPath();
      c.ellipse(
        x,
        y,
        3.2 + random() * 3.5,
        1.8 + random() * 2.2,
        random() * Math.PI,
        0,
        Math.PI * 2,
      );
      c.fill();
    } else {
      // Small gravel stone / sunlit pebble
      c.fillStyle = random() < 0.5 ? "#b4a38288" : "#4e412e77";
      const s = 1.2 + random() * 1.8;
      c.fillRect(x, y, s, s * 0.85);
    }
  }
  c.restore();
}
