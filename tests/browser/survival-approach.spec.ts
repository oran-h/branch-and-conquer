import { expect, test } from "@playwright/test";
import { openGame } from "./keyboard-match";
import { startMode } from "./menu-helpers";

// #811: during the last 30 seconds before a wave, the top bar names its
// approach and the minimap shows an arrow where the waves set out. The cue
// clears on the wave's tick, when the next countdown starts over a minute.

test("the wave countdown names the approach in its last 30 seconds", async ({
  page,
}, info) => {
  const errors = await openGame(page);
  await startMode(page, "survival");
  const wave = page.locator("#survival-wave");
  const arrow = page.locator("#survival-approach");

  // A fresh countdown (60 s) is outside the window: no cue, no arrow.
  await expect(wave).toHaveText(/^Wave 1\/3 in [01]:\d\d$/);
  await expect(arrow).toBeHidden();

  // 35 s in, 25 s remain: the label names the approach and the arrow shows.
  await page.evaluate(() => window.__BAC__!.advance(35 * 20));
  await expect(wave).toHaveText(/ · North-east approach$/);
  await expect(arrow).toBeVisible();
  // Top bar and its Pause action still fit inside the viewport cleanly.
  const fit = await page.evaluate(() => {
    const bar = document.querySelector(".topbar")!;
    const pause = document.getElementById("pause")!.getBoundingClientRect();
    return {
      overflows: bar.scrollWidth > bar.clientWidth,
      pauseRight: pause.right,
      viewportWidth: window.innerWidth,
    };
  });
  expect(fit.overflows).toBe(false);
  expect(fit.pauseRight).toBeLessThanOrEqual(fit.viewportWidth);
  // The arrow sits inside the minimap's box.
  const canvas = (await page.locator("#minimap").boundingBox())!;
  const point = (await arrow.boundingBox())!;
  expect(point.x).toBeGreaterThanOrEqual(canvas.x);
  expect(point.x + point.width).toBeLessThanOrEqual(canvas.x + canvas.width);
  expect(point.y).toBeGreaterThanOrEqual(canvas.y);
  expect(point.y + point.height).toBeLessThanOrEqual(canvas.y + canvas.height);
  await page.screenshot({
    path: info.outputPath("survival-approach.png"),
  });

  // The wave arrives: the cue clears while the next countdown is long.
  await page.evaluate(() => window.__BAC__!.advance(26 * 20));
  await expect(wave).toHaveText(/^Wave 2\/3 in /);
  await expect(wave).not.toHaveText(/approach/);
  await expect(arrow).toBeHidden();
  expect(errors).toEqual([]);
});
