import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { createServer } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../..");
const modelsDir = path.join(repo, "tools/sprite-baker/models");
const outPath =
  process.argv[2] ||
  path.join(repo, "output/render-studio/vertical-slice-1600x900.png");
await mkdir(path.dirname(outPath), { recursive: true });

const server = await createServer({
  root: here,
  server: {
    host: "127.0.0.1",
    port: 0,
    fs: { allow: [repo] },
  },
  plugins: [
    {
      name: "serve-baker-models",
      configureServer(srv) {
        srv.middlewares.use("/models", async (req, res, next) => {
          try {
            const file = path.join(
              modelsDir,
              (req.url || "").replace(/^\/+/, ""),
            );
            const data = await readFile(file);
            res.setHeader(
              "Content-Type",
              file.endsWith(".glb") ? "model/gltf-binary" : "model/gltf+json",
            );
            res.end(data);
          } catch {
            next();
          }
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
  viewport: { width: 1600, height: 900 },
  deviceScaleFactor: 1,
});
page.on("pageerror", (err) => console.error("PAGE ERROR:", err));
page.on("console", (msg) => {
  if (msg.type() === "error") console.error("CONSOLE ERROR:", msg.text());
});

await page.goto(`http://127.0.0.1:${port}/`);
await page.waitForFunction(() => window.__STUDIO_READY__ === true, null, {
  timeout: 90000,
});
const dataUrl = await page.evaluate(() =>
  document.querySelector("canvas").toDataURL("image/png"),
);
const base64 = dataUrl.replace(/^data:image\/png;base64,/, "");
await writeFile(outPath, Buffer.from(base64, "base64"));
console.log(`Rendered Visual Vertical Slice -> ${outPath}`);

await browser.close();
await server.close();
