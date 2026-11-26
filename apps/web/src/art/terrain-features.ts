import {
  TERRAIN_SPARSE_FOREST,
  TERRAIN_MUD,
  type Battlefield,
} from "@bac/shared";
import { TILE_PIXELS } from "../rendering/metrics";

function drawMud(
  c: CanvasRenderingContext2D,
  map: Battlefield,
  random: () => number,
): void {
  const { width, height, terrain } = map;
  // Organic asymmetric wet-mud blotches with feathered edges (no rectangular borders!)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (terrain[y * width + x] !== TERRAIN_MUD) continue;
      const cx = (x + 0.5) * TILE_PIXELS;
      const cy = (y + 0.5) * TILE_PIXELS;
      for (let b = 0; b < 3; b++) {
        const bx = cx + (random() - 0.5) * 20;
        const by = cy + (random() - 0.5) * 20;
        const r = TILE_PIXELS * (0.52 + random() * 0.34);
        const grad = c.createRadialGradient(bx, by, r * 0.12, bx, by, r);
        grad.addColorStop(0, "rgba(58, 44, 28, 0.72)");
        grad.addColorStop(0.55, "rgba(74, 56, 36, 0.48)");
        grad.addColorStop(1, "rgba(74, 56, 36, 0)");
        c.fillStyle = grad;
        c.beginPath();
        c.arc(bx, by, r, 0, Math.PI * 2);
        c.fill();
      }
      // Subtle organic wet puddle sheen (no polka-dot grid)
      if (random() < 0.65) {
        const px = cx + (random() - 0.5) * 18;
        const py = cy + (random() - 0.5) * 16;
        const rx = 6 + random() * 8;
        const ry = 3 + random() * 4.5;
        const rot = (random() - 0.5) * 0.9;
        c.fillStyle = "rgba(38, 46, 48, 0.38)";
        c.beginPath();
        c.ellipse(px, py, rx, ry, rot, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = "rgba(182, 204, 212, 0.18)";
        c.beginPath();
        c.ellipse(
          px - rx * 0.18,
          py - ry * 0.2,
          rx * 0.55,
          ry * 0.36,
          rot,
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
  // Soft shaded pine-needle floor under sparse forests (3D PBR saplings are placed by TerrainRenderer)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (terrain[y * width + x] !== TERRAIN_SPARSE_FOREST) continue;
      const cx = (x + 0.5 + (random() - 0.5) * 0.25) * TILE_PIXELS;
      const cy = (y + 0.5 + (random() - 0.5) * 0.25) * TILE_PIXELS;
      const r = TILE_PIXELS * (0.64 + random() * 0.22);
      const grad = c.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
      grad.addColorStop(0, "rgba(28, 42, 20, 0.44)");
      grad.addColorStop(1, "rgba(28, 42, 20, 0)");
      c.fillStyle = grad;
      c.beginPath();
      c.arc(cx, cy, r, 0, Math.PI * 2);
      c.fill();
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
