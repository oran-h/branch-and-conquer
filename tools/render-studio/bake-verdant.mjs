import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { createServer } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../..");
const outPath = path.join(repo, "apps/web/src/art/verdant-meadow.jpg");

// Build authoritative Verdant Divide map data via Vite SSR loader
const server = await createServer({
  root: here,
  server: { host: "127.0.0.1", port: 0, fs: { allow: [repo] } },
  resolve: {
    alias: {
      "@bac/shared": path.join(repo, "packages/shared/src/index.ts"),
      "@bac/content": path.join(repo, "packages/content/src/index.ts"),
    },
  },
  plugins: [
    {
      name: "serve-verdant-map",
      configureServer(srv) {
        srv.middlewares.use("/verdant-map.json", async (_req, res) => {
          const mod = await srv.ssrLoadModule(
            path.join(repo, "packages/content/src/maps/verdant-divide.ts"),
          );
          const map = mod.createBattlefield(true, true);
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(map));
        });
      },
    },
  ],
  logLevel: "silent",
});
await server.listen();
const { port } = server.httpServer.address();

const browser = await chromium.launch({
  args: ["--use-gl=angle", "--use-angle=swiftshader"],
});
const page = await browser.newPage({
  viewport: { width: 2880, height: 1920 },
  deviceScaleFactor: 1,
});
page.on("pageerror", (err) => console.error("PAGE ERROR:", err));
page.on("console", (msg) => {
  if (msg.type() === "error") console.error("CONSOLE ERROR:", msg.text());
});

await page.goto(`http://127.0.0.1:${port}/bake-verdant.html`);
await page.waitForFunction(() => window.__BAKE_READY__ === true, null, {
  timeout: 120000,
});
const dataUrl = await page.evaluate(() =>
  document.querySelector("canvas").toDataURL("image/jpeg", 0.88),
);
const buf = Buffer.from(
  dataUrl.replace(/^data:image\/jpeg;base64,/, ""),
  "base64",
);
await writeFile(outPath, buf);
console.log(
  `Baked 3D PBR Verdant Divide -> ${outPath} (${Math.round(buf.length / 1024)} KB)`,
);

await browser.close();
await server.close();
