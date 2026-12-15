// Bakes the 5 downloaded 2K Poly Haven CC0 PBR sets in tools/render-studio/assets/
// into compact 512x512 pre-lit, tileable JPG surface maps in apps/web/src/art/pbr/
// using the exact NW directional sun & v5 color grading of tools/render-studio/.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { createServer } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../..");
const outDir = path.join(repo, "apps/web/src/art/pbr");
await mkdir(outDir, { recursive: true });

const TILES = [
  {
    src: "grass_ground",
    out: "grass-lush.jpg",
    pow: 1.16,
    tint: [0.56, 0.94, 0.38],
    bump: 1.15,
  },
  {
    src: "sparse_grass",
    out: "grass-sparse.jpg",
    pow: 1.14,
    tint: [0.72, 0.88, 0.44],
    bump: 1.1,
  },
  {
    src: "brown_mud_02",
    out: "dirt-mud.jpg",
    pow: 1.05,
    tint: [1.14, 1.05, 0.86],
    bump: 1.2,
  },
  {
    src: "dark_rock_02",
    out: "granite-rock.jpg",
    pow: 1.04,
    tint: [1.28, 1.26, 1.2],
    bump: 1.35,
  },
  {
    src: "concrete_floor_worn_001",
    out: "concrete-worn.jpg",
    pow: 1.02,
    tint: [0.84, 0.86, 0.82],
    bump: 0.9,
  },
];

const server = await createServer({
  root: here,
  server: { host: "127.0.0.1", port: 0, fs: { allow: [repo] } },
  logLevel: "silent",
});
await server.listen();
const { port } = server.httpServer.address();

const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(`http://127.0.0.1:${port}/`);

for (const tile of TILES) {
  const dataUrl = await page.evaluate(async (cfg) => {
    const loadImg = (url) =>
      new Promise((res, rej) => {
        const img = new Image();
        img.onload = () => res(img);
        img.onerror = rej;
        img.src = url;
      });
    const [alb, nor] = await Promise.all([
      loadImg(`/assets/${cfg.src}/albedo.jpg`),
      loadImg(`/assets/${cfg.src}/normal.jpg`),
    ]);
    const size = 512;
    const c1 = document.createElement("canvas");
    c1.width = size;
    c1.height = size;
    const ctx1 = c1.getContext("2d");
    ctx1.drawImage(alb, 0, 0, size, size);
    const aData = ctx1.getImageData(0, 0, size, size);

    const c2 = document.createElement("canvas");
    c2.width = size;
    c2.height = size;
    const ctx2 = c2.getContext("2d");
    ctx2.drawImage(nor, 0, 0, size, size);
    const nData = ctx2.getImageData(0, 0, size, size).data;

    // Baked NW directional sun (-0.58, -0.58, 0.57) matching Vertical Slice v5
    const lx = -0.58,
      ly = -0.58,
      lz = 0.57;
    const d = aData.data;
    for (let i = 0; i < d.length; i += 4) {
      const nx = (nData[i] / 255) * 2 - 1;
      const ny = (nData[i + 1] / 255) * 2 - 1;
      const nz = Math.max(0.05, (nData[i + 2] / 255) * 2 - 1);
      const len = Math.hypot(nx * cfg.bump, ny * cfg.bump, nz);
      const dot = Math.max(
        0,
        ((nx * cfg.bump) / len) * lx +
          ((ny * cfg.bump) / len) * ly +
          (nz / len) * lz,
      );
      const shade = 0.72 + dot * 0.54;
      for (let k = 0; k < 3; k++) {
        const v = Math.pow(d[i + k] / 255, cfg.pow) * cfg.tint[k] * shade;
        d[i + k] = Math.max(0, Math.min(255, Math.round(v * 255)));
      }
    }
    ctx1.putImageData(aData, 0, 0);
    return c1.toDataURL("image/jpeg", 0.84);
  }, tile);

  const buf = Buffer.from(
    dataUrl.replace(/^data:image\/jpeg;base64,/, ""),
    "base64",
  );
  await writeFile(path.join(outDir, tile.out), buf);
  console.log(
    `Exported apps/web/src/art/pbr/${tile.out} (${Math.round(buf.length / 1024)} KB)`,
  );
}

await browser.close();
await server.close();
