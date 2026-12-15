import { expect, test, type Page } from "@playwright/test";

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
  await expect(level(page)).toHaveText("105%");
  for (let i = 0; i < 10; i++) await page.mouse.wheel(0, 10);
  await expect(level(page)).toHaveText("100%");
  expect(errors).toEqual([]);
});

test("one wheel notch zooms gently and a large delta is capped", async ({
  page,
}) => {
  await page.mouse.wheel(0, -100);
  await expect(level(page)).toHaveText("105%");
  await page.mouse.wheel(0, -300);
  await expect(level(page)).toHaveText("116%");
  expect(errors).toEqual([]);
});

test("a pinch zooms proportionally around the pointer", async ({ page }) => {
  const field = (await page.locator("#game canvas").boundingBox())!;
  const pointer = {
    x: Math.round(field.x + field.width * 0.7),
    y: Math.round(field.y + field.height / 2),
  };
  await page.mouse.move(pointer.x, pointer.y);
  const headquarters = () =>
    page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  const before = await headquarters();
  await page.keyboard.down("Control");
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -2.5);
  await page.keyboard.up("Control");
  await expect(level(page)).toHaveText("110%");
  await expect
    .poll(async () => (await headquarters()).x)
    .toBeCloseTo(pointer.x + (before.x - pointer.x) * 1.1, 0);
  expect(errors).toEqual([]);
});
