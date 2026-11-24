import {
  TERRAIN_SPARSE_FOREST,
  TERRAIN_MUD,
  type Battlefield,
} from "@bac/shared";
import { TILE_PIXELS } from "../rendering/metrics";

function drawConnectedBlob(
  c: CanvasRenderingContext2D,
  map: Battlefield,
  kind: number,
  radiusFactor: number,
  color: string,
): void {
  const { width, height, terrain } = map;
  const isKind = (x: number, y: number) =>
    x >= 0 &&
    y >= 0 &&
    x < width &&
    y < height &&
    terrain[y * width + x] === kind;
  const r = TILE_PIXELS * radiusFactor;
  c.fillStyle = color;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!isKind(x, y)) continue;
      const cx = (x + 0.5) * TILE_PIXELS;
      const cy = (y + 0.5) * TILE_PIXELS;
      c.beginPath();
      c.arc(cx, cy, r, 0, Math.PI * 2);
      c.fill();
      if (isKind(x + 1, y)) {
        c.fillRect(cx, cy - r, TILE_PIXELS, r * 2);
      }
      if (isKind(x, y + 1)) {
        c.fillRect(cx - r, cy, r * 2, TILE_PIXELS);
      }
      if (isKind(x + 1, y) && isKind(x, y + 1) && isKind(x + 1, y + 1)) {
        c.fillRect(cx, cy, TILE_PIXELS, TILE_PIXELS);
      }
    }
  }
}

function drawMud(
  c: CanvasRenderingContext2D,
  map: Battlefield,
  random: () => number,
): void {
  const { width, height, terrain } = map;
  drawConnectedBlob(c, map, TERRAIN_MUD, 0.56, "rgba(86, 62, 38, 0.62)");
  drawConnectedBlob(c, map, TERRAIN_MUD, 0.44, "rgba(63, 44, 27, 0.8)");

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (terrain[y * width + x] !== TERRAIN_MUD) continue;
      const cx = (x + 0.5) * TILE_PIXELS;
      const cy = (y + 0.5) * TILE_PIXELS;
      // Glossy standing-water puddles inside the mud
      for (let i = 0; i < 3; i++) {
        const px = cx + (random() - 0.5) * 24;
        const py = cy + (random() - 0.5) * 22;
        const rx = 4 + random() * 6;
        const ry = 2.5 + random() * 3.5;
        c.fillStyle = "rgba(42, 30, 19, 0.68)";
        c.beginPath();
        c.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = "rgba(170, 190, 196, 0.22)";
        c.beginPath();
        c.ellipse(
          px - rx * 0.2,
          py - ry * 0.25,
          rx * 0.5,
          ry * 0.35,
          0,
          0,
          Math.PI * 2,
        );
        c.fill();
      }
    }
  }
}

function drawForests(
  c: CanvasRenderingContext2D,
  map: Battlefield,
  random: () => number,
): void {
  const { width, height, terrain } = map;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (terrain[y * width + x] !== TERRAIN_SPARSE_FOREST) continue;
      const cx = (x + 0.5) * TILE_PIXELS;
      const cy = (y + 0.5) * TILE_PIXELS;

      // Shaded woodland floor
      c.fillStyle = "rgba(28, 48, 26, 0.48)";
      c.beginPath();
      c.arc(cx, cy, TILE_PIXELS * 0.58, 0, Math.PI * 2);
      c.fill();

      // Small, separated canopies leave the traversable floor visible.
      for (let i = 0; i < 2; i++) {
        const tx = cx + (random() - 0.5) * 20;
        const ty = cy + (random() - 0.5) * 18;
        const r = 5 + random() * 3;

        // Ground shadow
        c.fillStyle = "rgba(14, 24, 14, 0.42)";
        c.beginPath();
        c.ellipse(tx + 2.5, ty + 4, r * 1.05, r * 0.85, 0, 0, Math.PI * 2);
        c.fill();

        // Deep evergreen base
        c.fillStyle = "#1f4725";
        c.beginPath();
        c.arc(tx, ty, r, 0, Math.PI * 2);
        c.fill();

        // Mid foliage crown
        c.fillStyle = "#2f6433";
        c.beginPath();
        c.arc(tx - 1, ty - 1.5, r * 0.76, 0, Math.PI * 2);
        c.fill();

        // Sunlit canopy highlight
        c.fillStyle = "#4d8a45";
        c.beginPath();
        c.arc(tx - 2.2, ty - 2.8, r * 0.42, 0, Math.PI * 2);
        c.fill();

        // Subtle dark outline matching stylized unit art
        c.strokeStyle = "rgba(18, 34, 20, 0.7)";
        c.lineWidth = 1;
        c.beginPath();
        c.arc(tx, ty, r, 0, Math.PI * 2);
        c.stroke();
      }
    }
  }
}

/** Paints lakes, mud flats, and woodland groves onto the battlefield ground canvas. */
export function drawTerrainFeatures(
  c: CanvasRenderingContext2D,
  map: Battlefield,
  random: () => number,
): void {
  drawMud(c, map, random);
  drawForests(c, map, random);
}
