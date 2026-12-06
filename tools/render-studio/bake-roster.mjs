import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { createServer } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../..");
const unitsDir = path.join(repo, "apps/web/src/art/units3d");

const server = await createServer({
  root: here,
  server: { host: "127.0.0.1", port: 0, fs: { allow: [repo] } },
  logLevel: "silent",
});
await server.listen();
const { port } = server.httpServer.address();

const browser = await chromium.launch({
  args: ["--use-gl=angle", "--use-angle=swiftshader"],
});
const page = await browser.newPage();
page.on("pageerror", (err) => console.error("PAGE ERROR:", err));
page.on("console", (msg) => {
  if (msg.type() === "error") console.error("CONSOLE ERROR:", msg.text());
});

const onlyArg = process.argv[2];
const query = onlyArg ? `?only=${encodeURIComponent(onlyArg)}` : "";
await page.goto(`http://127.0.0.1:${port}/bake-roster.html${query}`);
await page.waitForFunction(() => Boolean(window.__ROSTER_RESULT__), null, {
  timeout: 240000,
});
const results = await page.evaluate(() => window.__ROSTER_RESULT__);

for (const [name, sheet] of Object.entries(results)) {
  const buf = Buffer.from(
    sheet.dataUrl.replace(/^data:image\/png;base64,/, ""),
    "base64",
  );
  await writeFile(path.join(unitsDir, name), buf);
  console.log(
    `Baked ${name} (${Math.round(buf.length / 1024)} KB) | frame=${sheet.frameSize} | ${sheet.columns}x${sheet.rows} | originY=${sheet.originY.toFixed(4)}`,
  );
  if (sheet.muzzles) console.log(`  muzzles ${JSON.stringify(sheet.muzzles)}`);
}

await browser.close();
await server.close();
