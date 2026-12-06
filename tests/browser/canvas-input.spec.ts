import { expect, test, type Page } from "@playwright/test";
import { clickCanvasAt } from "./canvas-input";
import { resumeMatch } from "./match-controls";

// #564: a click straight after Resume can land on the pause banner. The helper
// waits for the real hidden state and names an overlay that covers a click.

const selected = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().selected);

async function startPaused(page: Page) {
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(3));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  await page.getByRole("button", { name: /^Pause/ }).click();
  await expect(page.locator("#paused-banner")).toBeVisible();
}

test("a click inside the pause banner is reported with the covering element and never reaches the game", async ({
  page,
}) => {
  await startPaused(page);
  const box = (await page.locator("#paused-banner").boundingBox())!;
  const inBanner = { x: box.x + box.width / 2, y: box.y + box.height / 2 };

  await expect(clickCanvasAt(page, inBanner)).rejects.toThrow(
    /would hit .*#paused-banner.*not the battlefield canvas/,
  );
  // The interception is kept with the test, and nothing was clicked.
  expect(
    test.info().attachments.map((attachment) => attachment.name),
  ).toContain("canvas-click-intercepted.json");
  expect(await selected(page)).toEqual([]);
  await expect(page.locator("#paused-banner")).toBeVisible();
});

test("Resume, then a native canvas click selects the unit", async ({
  page,
}) => {
  await startPaused(page);
  const unit = await page.evaluate(() => window.__BAC__!.screenPoint(3)!);
  await resumeMatch(page);
  await clickCanvasAt(page, unit);
  expect(await selected(page)).toEqual([3]);
  expect(
    test.info().attachments.map((attachment) => attachment.name),
  ).not.toContain("canvas-click-intercepted.json");
});
