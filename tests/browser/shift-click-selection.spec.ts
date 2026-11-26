import { expect, test, type Page } from "@playwright/test";

const selected = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().selected);

test("Shift-click adds and removes individual friendly units", async ({
  page,
}) => {
  test.setTimeout(60000);

  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();

  await page.waitForFunction(
    () =>
      window.__BAC__?.viewDrawn() && window.__BAC__!.snapshot().state.tick > 2,
  );

  const points = await page.evaluate(() => ({
    first: window.__BAC__!.screenPoint(3)!,
    second: window.__BAC__!.screenPoint(4)!,
    third: window.__BAC__!.screenPoint(5)!,
  }));

  // Normal click selects one Sentinel.
  await page.mouse.click(points.first.x, points.first.y);
  await expect.poll(() => selected(page)).toEqual([3]);

  await page.keyboard.down("Shift");

  // Two rapid Shift-clicks must add and then remove the same unit,
  // never triggering double-click selection of all visible Sentinels.
  await page.mouse.dblclick(points.second.x, points.second.y, {
    delay: 40,
  });
  await expect.poll(() => selected(page)).toEqual([3]);

  // Add two Sentinels.
  await page.mouse.click(points.second.x, points.second.y);
  await expect.poll(() => selected(page)).toEqual([3, 4]);

  await page.mouse.click(points.third.x, points.third.y);
  await expect.poll(() => selected(page)).toEqual([3, 4, 5]);

  // Remove specific units without affecting the others.
  await page.mouse.click(points.second.x, points.second.y);
  await expect.poll(() => selected(page)).toEqual([3, 5]);

  await page.mouse.click(points.first.x, points.first.y);
  await expect.poll(() => selected(page)).toEqual([5]);

  // Removing the last unit leaves an empty selection.
  await page.mouse.click(points.third.x, points.third.y);
  await expect.poll(() => selected(page)).toEqual([]);

  // Shift-click can add units again.
  await page.mouse.click(points.first.x, points.first.y);
  await expect.poll(() => selected(page)).toEqual([3]);

  await page.keyboard.up("Shift");

  // Normal clicking still replaces the selection.
  await page.mouse.click(points.second.x, points.second.y);
  await expect.poll(() => selected(page)).toEqual([4]);

  // Normal double-click still selects all visible Sentinels.
  await page.mouse.dblclick(points.first.x, points.first.y);
  await expect.poll(() => selected(page)).toEqual([3, 4, 5]);

  expect(errors).toEqual([]);
});
