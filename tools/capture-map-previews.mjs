import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const require = createRequire(path.join(process.cwd(), "package.json"));
const { chromium } = require("@playwright/test");

const OUT_DIR = path.join(process.cwd(), "apps/web/src/assets/map-previews");
fs.mkdirSync(OUT_DIR, { recursive: true });

const server = spawn(
  "pnpm",
  [
    "--filter",
    "@bac/web",
    "dev",
    "--host",
    "127.0.0.1",
    "--port",
    "5179",
    "--strictPort",
  ],
  { shell: true, stdio: "ignore" },
);

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Dev server is still starting up.
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("Dev server did not start in time");
}

const MAPS = [
  { id: "verdant-divide", mode: "skirmish" },
  { id: "copper-spring", mode: "skirmish" },
  { id: "alpine-spring", mode: "skirmish" },
  { id: "tidal-reach", mode: "naval" },
];

try {
  await waitForServer("http://127.0.0.1:5179");
  const browser = await chromium.launch({
    headless: true,
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });

  const page = await browser.newPage({
    viewport: { width: 1366, height: 768 },
  });
  for (const { id, mode } of MAPS) {
    await page.goto("http://127.0.0.1:5179/", { waitUntil: "networkidle" });
    await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
    if (mode === "naval") {
      await page.click("#mode-naval");
    } else {
      await page.click("#mode-skirmish");
      await page.click("#change-map");
      await page.click(`#map-select-dialog button[data-battlefield="${id}"]`);
    }
    await page.click("#start");
    await page.waitForFunction(() => window.__BAC__?.viewDrawn());
    // Reveal the battlefield for a clear tactical overview thumbnail, then zoom out slightly.
    await page.evaluate(async () => {
      const { view } = await import("/src/game/session.ts");
      view.state.explored[0].fill(1);
    });
    // Hide HUD badges over the canvas so the thumbnail is clean battlefield art.
    await page.addStyleTag({
      content:
        ".map-heading, .battlefield-actions, #control-groups, .tutorial-card { display: none !important; }",
    });
    await page.click("#zoom-out");
    await page.waitForTimeout(350);
    const canvas = page.locator("#game canvas");
    const box = await canvas.boundingBox();
    // Capture a clean 16:9 tactical crop (640x360 -> crisp at 480x270 / 320x180)
    const cropW = Math.min(box.width, 800);
    const cropH = Math.round((cropW * 9) / 16);
    const clip = {
      x: Math.round(box.x + (box.width - cropW) / 2),
      y: Math.round(box.y + (box.height - cropH) / 2),
      width: Math.round(cropW),
      height: Math.round(cropH),
    };
    const outPath = path.join(OUT_DIR, `${id}.jpg`);
    await page.screenshot({ path: outPath, type: "jpeg", quality: 86, clip });
    console.log(
      `Captured ${id}.jpg (${(fs.statSync(outPath).size / 1024).toFixed(1)} KB)`,
    );
  }

  await browser.close();
} finally {
  server.kill();
}
