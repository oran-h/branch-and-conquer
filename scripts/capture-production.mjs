import { chromium } from "@playwright/test";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { jpegUnderBudget } from "./capture-budget.mjs";

const [baseUrl, revision, destination] = process.argv.slice(2);
if (!baseUrl || !/^[a-f0-9]{40}$/.test(revision ?? "") || !destination) {
  throw new Error(
    "Usage: node scripts/capture-production.mjs <production URL> <commit SHA> <output directory>",
  );
}
const url = new URL(baseUrl);
if (url.protocol !== "https:") throw new Error("Production must use HTTPS");
const output = resolve(destination);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  timeout: 60000,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(60000);
  page.setDefaultNavigationTimeout(60000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  async function verifyRevision() {
    const response = await page.request.get(
      new URL(`/build-info.json?capture=${revision}`, url).href,
      { headers: { "Cache-Control": "no-cache" }, timeout: 60000 },
    );
    if (!response.ok())
      throw new Error("Production build information unavailable");
    const build = await response.json();
    if (build.revision !== revision) {
      throw new Error(
        `Expected ${revision}; production serves ${build.revision}`,
      );
    }
    return build;
  }
  const build = await verifyRevision();
  await page.goto(url.href, { waitUntil: "networkidle" });
  // The header also has a help button; open the visible title-menu action.
  await page
    .locator("#start-screen")
    .getByRole("button", { name: "How to play", exact: true })
    .click();
  const label = await page.locator("#build-version").innerText();
  if (!label.endsWith(revision.slice(0, 7))) {
    throw new Error(`Loaded page has a different revision: ${label}`);
  }
  await page.getByRole("button", { name: "Close field manual" }).click();
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.locator("#game canvas").waitFor({ state: "visible" });
  // Require actual simulation progress, not a loading/start overlay.
  // Software-renderer frame pacing is not a wall-clock gameplay benchmark.
  await page.waitForFunction(() => {
    const clock = document.querySelector("#match-time")?.textContent;
    return /^\d{2}:\d{2}$/.test(clock ?? "") && clock >= "00:01";
  });
  await page.evaluate(() => document.fonts.ready);
  if (await page.evaluate(() => typeof window.__BAC__ !== "undefined")) {
    throw new Error("Production exposes the development test hook");
  }
  const { image: screenshot } = await jpegUnderBudget((quality) =>
    page.screenshot({ type: "jpeg", quality }),
  );
  await verifyRevision();
  if (errors.length)
    throw new Error(`Production page errors: ${errors.join("; ")}`);
  await writeFile(resolve(output, "game.jpg"), screenshot);
  await writeFile(
    resolve(output, "capture.json"),
    JSON.stringify(
      {
        revision,
        version: build.version,
        capturedAt: new Date().toISOString(),
        productionUrl: url.href,
        viewport: { width: 1920, height: 1080 },
        imageSha256: createHash("sha256").update(screenshot).digest("hex"),
        workflowUrl: process.env.GITHUB_RUN_ID
          ? `https://github.com/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
          : null,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(`Captured production ${revision} (${screenshot.length} bytes)`);
} finally {
  await browser.close();
}
