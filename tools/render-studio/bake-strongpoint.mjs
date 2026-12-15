import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { chromium } from "@playwright/test";
import { createServer } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../..");
const server = await createServer({
  root: here,
  server: { host: "127.0.0.1", port: 0, fs: { allow: [repo] } },
  logLevel: "silent",
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({
    args: ["--use-gl=angle", "--use-angle=swiftshader"],
  });
  const page = await browser.newPage();
  page.on("pageerror", (error) => console.error(error));
  await page.goto(
    `http://127.0.0.1:${server.httpServer.address().port}/bake-strongpoint.html`,
  );
  await page.waitForFunction(
    () => Boolean(window.__STRONGPOINT_RESULT__),
    null,
    { timeout: 90000 },
  );
  const result = await page.evaluate(() => window.__STRONGPOINT_RESULT__);
  const png = Buffer.from(result.dataUrl.split(",")[1], "base64");
  await writeFile(
    path.join(repo, "apps/web/src/art/units3d/strongpoint.png"),
    png,
  );
  console.log(
    `Baked strongpoint.png: 3 × ${result.frameSize}px, originY=${result.originY}, ${png.length} bytes`,
  );
} finally {
  await browser?.close();
  await server.close();
}
