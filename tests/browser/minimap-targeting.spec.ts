import { expect, test, type Page } from "@playwright/test";

// #381: while Attack move or Patrol is armed, a left-click on the minimap
// sets the destination instead of moving the camera.

const orderOf = (page: Page, id: number) =>
  page.evaluate(
    (id) =>
      window.__BAC__!.snapshot().state.entities.find((e) => e.id === id)!.order,
    id,
  );

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(3));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
});

test("a minimap left-click sets the destination of an armed attack move or patrol", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  const attack = page.getByRole("button", { name: /^Attack move/ });
  const patrol = page.getByRole("button", { name: "Patrol", exact: true });
  const minimap = page.locator("#minimap");
  const box = (await minimap.boundingBox())!;

  const soldier = await page.evaluate(() => window.__BAC__!.screenPoint(3)!);
  await page.mouse.click(soldier.x, soldier.y);
  const hqBefore = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);

  // Attack move: the click becomes an attack-move order far to the east,
  // targeting ends, and the camera stays over the base.
  await attack.click();
  await expect(attack).toHaveClass(/\bactive\b/);
  await minimap.click({
    position: { x: box.width * 0.72, y: box.height * 0.45 },
  });
  await expect(attack).not.toHaveClass(/\bactive\b/);
  await expect
    .poll(async () => {
      const order = await orderOf(page, 3);
      return order.type === "attack-move" ? order.destination.x : 0;
    })
    .toBeGreaterThan(22_000);
  const hqAfter = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  expect(
    Math.hypot(hqAfter.x - hqBefore.x, hqAfter.y - hqBefore.y),
  ).toBeLessThan(4);

  // Patrol: the click becomes the far end of a patrol route.
  await patrol.click();
  await expect(patrol).toHaveAttribute("aria-pressed", "true");
  await minimap.click({
    position: { x: box.width * 0.3, y: box.height * 0.5 },
  });
  await expect(patrol).toHaveAttribute("aria-pressed", "false");
  await expect.poll(async () => (await orderOf(page, 3)).type).toBe("patrol");

  expect(errors).toEqual([]);
});

test("a minimap left-click with nothing armed still moves the camera", async ({
  page,
}) => {
  const minimap = page.locator("#minimap");
  const box = (await minimap.boundingBox())!;
  const soldier = await page.evaluate(() => window.__BAC__!.screenPoint(3)!);
  await page.mouse.click(soldier.x, soldier.y);
  const before = await orderOf(page, 3);
  const hqBefore = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);

  await minimap.click({
    position: { x: box.width * 0.72, y: box.height * 0.45 },
  });
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());

  const hqAfter = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  expect(
    Math.hypot(hqAfter.x - hqBefore.x, hqAfter.y - hqBefore.y),
  ).toBeGreaterThan(100);
  expect((await orderOf(page, 3)).type).toBe(before.type);
});
