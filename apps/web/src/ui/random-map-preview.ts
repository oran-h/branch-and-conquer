import { BATTLEFIELDS } from "@bac/content";
import {
  TERRAIN_BRIDGE,
  TERRAIN_FOREST,
  TERRAIN_LAKE,
  TERRAIN_MUD,
  TERRAIN_OPEN,
  TERRAIN_ROCK,
  TERRAIN_SPARSE_FOREST,
  TILE,
} from "@bac/shared";

const TERRAIN_PALETTE: Record<number, string> = {
  [TERRAIN_OPEN]: "#465e3d",
  [TERRAIN_ROCK]: "#6c736b",
  [TERRAIN_LAKE]: "#235a72",
  [TERRAIN_BRIDGE]: "#8b795c",
  [TERRAIN_FOREST]: "#243b24",
  [TERRAIN_SPARSE_FOREST]: "#334d2d",
  [TERRAIN_MUD]: "#5a4d3a",
};

/**
 * Draws a crisp, deterministic tactical overview of a procedural Random Map
 * seed directly onto a `<canvas>` without instantiating Phaser or WebGL.
 */
export function drawRandomMapPreview(
  canvas: HTMLCanvasElement,
  seed: number,
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const map = BATTLEFIELDS.random.create(seed >>> 0);
  const w = canvas.width;
  const h = canvas.height;
  const tileW = w / map.width;
  const tileH = h / map.height;

  ctx.fillStyle = "#162018";
  ctx.fillRect(0, 0, w, h);

  // Terrain tiles
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const idx = y * map.width + x;
      const t = map.terrain[idx] ?? TERRAIN_OPEN;
      const elev = map.elevation?.[idx] ?? 0;
      ctx.fillStyle =
        t === TERRAIN_OPEN && elev > 0
          ? "#59734a"
          : (TERRAIN_PALETTE[t] ?? "#465e3d");
      ctx.fillRect(
        Math.floor(x * tileW),
        Math.floor(y * tileH),
        Math.ceil(tileW),
        Math.ceil(tileH),
      );
    }
  }

  // Crystal deposits
  ctx.fillStyle = "#c9ef78";
  for (const deposit of map.deposits) {
    if (deposit.salvage) continue;
    const dx = (deposit.x / (map.width * TILE)) * w;
    const dy = (deposit.y / (map.height * TILE)) * h;
    ctx.beginPath();
    ctx.arc(dx, dy, Math.max(2.2, tileW * 0.55), 0, Math.PI * 2);
    ctx.fill();
  }

  // Starting HQ markers (Blue & Red)
  const hqs = BATTLEFIELDS.random.headquarters;
  const colors = ["#5bc0eb", "#f0786c"] as const;
  for (let i = 0; i < hqs.length; i++) {
    const [tx, ty] = hqs[i]!;
    const cx = (tx + 0.5) * tileW;
    const cy = (ty + 0.5) * tileH;
    ctx.fillStyle = "#0c100d";
    ctx.beginPath();
    ctx.arc(cx, cy, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = colors[i]!;
    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle tactical grid overlay
  ctx.strokeStyle = "rgba(193, 217, 144, 0.08)";
  ctx.lineWidth = 1;
  for (let gx = 1; gx < 6; gx++) {
    const x = Math.round((w * gx) / 6) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let gy = 1; gy < 4; gy++) {
    const y = Math.round((h * gy) / 4) + 0.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
}
