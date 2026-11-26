import { expect, test, type Page } from "@playwright/test";

// #606: a trackpad sends many small wheel deltas for one gesture. Each used to
// zoom a full step (×1.1 or ×0.9), so a light swipe jumped to the zoom limit.
// Now a small delta zooms by part of a step, a mouse-wheel notch is still one
// step, and a pinch (ctrlKey) zooms in proportion too.

const level = (page: Page) => page.getByLabel("Zoom level");

let errors: string[];

test.beforeEach(async ({ page }) => {
  errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  await expect(level(page)).toHaveText("100%");
  const field = (await page.locator("#game canvas").boundingBox())!;
  await page.mouse.move(field.x + field.width / 2, field.y + field.height / 2);
});

test("ten small trackpad deltas zoom as much as one wheel notch", async ({
  page,
}) => {
  for (let i = 0; i < 10; i++) await page.mouse.wheel(0, -10);
  await expect(level(page)).toHaveText("110%");
  for (let i = 0; i < 10; i++) await page.mouse.wheel(0, 10);
  await expect(level(page)).toHaveText("99%");
  expect(errors).toEqual([]);
});

test("a mouse-wheel notch is still one full step, whatever its size", async ({
  page,
}) => {
  await page.mouse.wheel(0, -100);
  await expect(level(page)).toHaveText("110%");
  await page.mouse.wheel(0, -300);
  await expect(level(page)).toHaveText("121%");
  expect(errors).toEqual([]);
});

test("a pinch zooms in proportion to its small deltas", async ({ page }) => {
  await page.keyboard.down("Control");
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -2.5);
  await page.keyboard.up("Control");
  await expect(level(page)).toHaveText("110%");
  expect(errors).toEqual([]);
});
