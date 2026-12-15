// Bakes the models in tools/sprite-baker/models into the sprite sheets listed
// in sheets.js.
// Usage: node tools/sprite-baker/run.mjs [--check] [--only=soldier]
// --check writes nothing and fails if a result differs from a committed sheet.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { createServer } from "vite";
import { decodePng, encodePng } from "./png.mjs";
import { MODELS, modelFile } from "./sheets.js";
import { selectLegacySheets } from "./selection.mjs";

/**
 * --check allows small differences because software rendering is exact on one
 * platform but can round differently on another CPU architecture.
 */
const TOLERANCE = { largest: 24, share: 0.02 };

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../..");
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [key, value = "true"] = a.replace(/^--/, "").split("=");
    return [key, value];
  }),
);
const check = args.check === "true";
const targets = selectLegacySheets(args.only);
const game = path.join(repo, "apps/web/src/art/units3d");
const review = path.join(repo, "output/sprite-baker");

for (const [name, recorded] of Object.entries(MODELS)) {
  const file = `models/${modelFile(name)}`;
  const model = await readFile(path.join(here, file));
  const sha = createHash("sha256").update(model).digest("hex");
  if (sha !== recorded)
    throw new Error(`${file} has SHA-256 ${sha}, not the recorded one`);
}

/** Puts an image on the game's ground color, for review. */
function onGround(rgba) {
  const ground = [0x3d, 0x56, 0x38],
    out = Buffer.alloc(rgba.length);
  for (let i = 0; i < rgba.length; i += 4) {
    const alpha = rgba[i + 3] / 255;
    for (let k = 0; k < 3; k++)
      out[i + k] = Math.round(rgba[i + k] * alpha + ground[k] * (1 - alpha));
    out[i + 3] = 255;
  }
  return out;
}

/** Compares baked pixels with a committed PNG; returns a report line. */
function compare(file, width, height, rgba) {
  const committed = decodePng(file);
  if (committed.width !== width || committed.height !== height)
    return { within: false, report: "DIFFERS in size" };
  let differing = 0,
    largest = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    let delta = 0;
    for (let k = 0; k < 4; k++)
      delta = Math.max(delta, Math.abs(rgba[i + k] - committed.rgba[i + k]));
    if (delta) differing++;
    largest = Math.max(largest, delta);
  }
  if (!differing)
    return {
      within: true,
      report: "has identical pixels (the PNG compression differs)",
    };
  const total = width * height,
    within =
      largest <= TOLERANCE.largest && differing / total <= TOLERANCE.share;
  return {
    within,
    report: `${within ? "within tolerance" : "DIFFERS"}: ${differing} of ${total} pixels differ, largest channel difference ${largest}`,
  };
}

const server = await createServer({
  root: here,
  configFile: false,
  logLevel: "warn",
  server: { port: 5180, strictPort: true, fs: { allow: [repo] } },
});
await server.listen();
// Software rendering (SwiftShader) on every platform: no GPU is needed, and
// the same machine always produces the same bytes.
const browser = await chromium.launch({
  args: [
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--ignore-gpu-blocklist",
  ],
});
let failed = false;
try {
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.error("page error:", e.message));
  await page.goto("http://localhost:5180/");
  await page.waitForFunction(() => typeof window.bake === "function");
  for (const [name, sheet] of targets) {
    const started = Date.now();
    const result = await page.evaluate((name) => window.bake(name), name);
    console.log(
      JSON.stringify({
        sheet: name,
        seconds: (Date.now() - started) / 1000,
        renderer: result.renderer,
        frame: result.frame,
        frames: result.frames,
        origin: result.origin,
      }),
    );
    const { width, height } = result;
    const contact = [];
    for (const [i, image] of result.images.entries()) {
      const file = sheet.teams ? `${name}-${i}.png` : `${name}.png`;
      const rgba = Buffer.from(image, "base64");
      contact.push(onGround(rgba));
      const baked = encodePng(width, height, rgba);
      if (!check) {
        await mkdir(game, { recursive: true });
        await writeFile(path.join(game, file), baked);
        console.log(`${file} ${(baked.length / 1024).toFixed(0)} KB`);
        continue;
      }
      const committed = await readFile(path.join(game, file));
      if (baked.equals(committed)) {
        console.log(`${file} identical to the committed sheet`);
        continue;
      }
      const { within, report } = compare(committed, width, height, rgba);
      console.log(`${file} ${report}`);
      failed ||= !within;
    }
    if (!check) {
      // Contact sheet: every team's row on the game's ground color.
      await mkdir(review, { recursive: true });
      await writeFile(
        path.join(review, `${name}-contact.png`),
        encodePng(width, height * contact.length, Buffer.concat(contact)),
      );
    }
  }
} finally {
  await browser.close();
  await server.close();
}
if (failed) process.exit(1);
