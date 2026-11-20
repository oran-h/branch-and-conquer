import { expect, test, type Page } from "@playwright/test";

async function tilePoint(page: Page, tileX: number, tileY: number) {
  return page.evaluate(
    ([tx, ty]) => {
      const game = window.__BAC__!;
      const s = game.snapshot().state;
      const a = s.entities.find((e) => e.id === 1)!;
      const b = s.entities.find((e) => e.id === 3)!;
      const pa = game.screenPoint(1)!,
        pb = game.screenPoint(3)!;
      const sx = (pb.x - pa.x) / (b.x - a.x),
        sy = (pb.y - pa.y) / (b.y - a.y);
      return {
        x: pa.x + ((tx! + 0.5) * 1000 - a.x) * sx,
        y: pa.y + ((ty! + 0.5) * 1000 - a.y) * sy,
      };
    },
    [tileX, tileY],
  );
}

const state = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await expect(page.locator("#start-screen")).toBeHidden();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
  await page.waitForFunction(
    () => window.__BAC__!.viewDrawn(),
    {},
    { timeout: 5000 },
  );
});

test("minimap right-click orders units, sets HQ rally, and cancels targeting without moving camera", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.getByRole("button", { name: /Select combat units/ }).click();
  const hqBefore = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);

  const minimap = page.locator("#minimap");
  const box = (await minimap.boundingBox())!;
  await minimap.click({
    button: "right",
    position: { x: box.width * 0.72, y: box.height * 0.45 },
  });

  await expect
    .poll(async () => {
      const s = await state(page);
      const u = s.entities.find((e) => e.id === 3)!;
      return u.order.type === "move" ? u.order.destination.x : 0;
    })
    .toBeGreaterThan(22_000);

  // Camera stayed anchored over the base while units marched east.
  const hqAfter = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  expect(
    Math.hypot(hqAfter.x - hqBefore.x, hqAfter.y - hqBefore.y),
  ).toBeLessThan(4);

  // Minimap right-click while HQ is selected sets rally without moving camera,
  // and right-clicking minimap while targeting cancels targeting cleanly.
  const hqPt = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hqPt.x, hqPt.y);
  await minimap.click({
    button: "right",
    position: { x: box.width * 0.45, y: box.height * 0.6 },
  });
  await expect
    .poll(async () => {
      const s = await state(page);
      return s.entities.find((e) => e.id === 1)!.rally.x;
    })
    .toBeGreaterThan(15_000);

  const buildBtn = page.getByRole("button", { name: /Build Turret/ });
  await buildBtn.click();
  await expect(buildBtn).toHaveAttribute("aria-pressed", "true");
  await minimap.click({
    button: "right",
    position: { x: box.width * 0.6, y: box.height * 0.3 },
  });
  await expect(buildBtn).toHaveAttribute("aria-pressed", "false");

  expect(errors).toEqual([]);
});

test("Shift+right-click queues waypoints, double-click selects visible units of the same type, and manual documents controls", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  // Double-click friendly Sentinel selects all 3 visible Sentinels, excluding Harvester/HQ
  const sentinelPt = await page.evaluate(() => window.__BAC__!.screenPoint(3)!);
  const second = await page.evaluate(() => window.__BAC__!.screenPoint(4)!);
  await page.mouse.click(sentinelPt.x, sentinelPt.y);
  await page.mouse.click(second.x, second.y);
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected))
    .toEqual([4]);
  await page.mouse.dblclick(sentinelPt.x, sentinelPt.y);
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected))
    .toEqual([3, 4, 5]);

  // Shift+double-click Harvester adds it to the existing Sentinel selection
  const harvesterPt = await page.evaluate(() =>
    window.__BAC__!.screenPoint(2)!,
  );
  await page.keyboard.down("Shift");
  await page.mouse.dblclick(harvesterPt.x, harvesterPt.y);
  await page.keyboard.up("Shift");
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected))
    .toEqual([3, 4, 5, 2]);

  // Select Sentinel #3 individually and queue a 2-leg path with Shift + right-click
  await page.keyboard.press("Escape");
  const s3Start = await page.evaluate(() => {
    const s = window.__BAC__!.snapshot().state;
    const u = s.entities.find((e) => e.id === 3)!;
    return {
      screen: window.__BAC__!.screenPoint(3)!,
      tx: Math.floor(u.x / 1000),
      ty: Math.floor(u.y / 1000),
    };
  });
  await page.mouse.click(s3Start.screen.x, s3Start.screen.y);

  const targetTileX = s3Start.tx + 2;
  const targetTileY = s3Start.ty + 2;
  const leg1 = await tilePoint(page, s3Start.tx + 2, s3Start.ty);
  const leg2 = await tilePoint(page, targetTileX, targetTileY);
  await page.mouse.click(leg1.x, leg1.y, { button: "right" });
  await page.keyboard.down("Shift");
  await page.mouse.click(leg2.x, leg2.y, { button: "right" });
  await page.keyboard.up("Shift");

  await expect
    .poll(async () => {
      const u = (await state(page)).entities.find((e) => e.id === 3)!;
      return (u.waypoints ?? []).length;
    })
    .toBe(1);

  // Advance simulation and verify it clears leg 1 and reaches leg 2
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.evaluate(() => window.__BAC__!.advance(450));
  const arrived = (await state(page)).entities.find((e) => e.id === 3)!;
  expect(arrived.order.type).toBe("idle");
  expect(arrived.waypoints ?? []).toEqual([]);
  expect(
    Math.hypot(
      arrived.x - (targetTileX * 1000 + 500),
      arrived.y - (targetTileY * 1000 + 500),
    ),
  ).toBeLessThan(350);

  // Field manual documents all new controls without losing Artillery/Sell
  await page.getByRole("button", { name: /^Resume/ }).click();
  await page.getByRole("button", { name: "How to play" }).click();
  const help = page.locator("#help-dialog");
  await expect(help).toContainText("Artillery");
  await expect(help).toContainText("Sell");
  await expect(help).toContainText("Double-click unit");
  await expect(help).toContainText("Shift + right click ground");
  await expect(help).toContainText("Right click minimap");
  expect(errors).toEqual([]);
});

test("a move order interrupts double-click selection", async ({ page }) => {
  const sentinelPt = await page.evaluate(() => window.__BAC__!.screenPoint(3)!);
  await page.mouse.click(sentinelPt.x, sentinelPt.y);
  await page.mouse.click(sentinelPt.x + 12, sentinelPt.y + 5, {
    button: "right",
  });
  await page.mouse.click(sentinelPt.x, sentinelPt.y);
  expect(
    await page.evaluate(() => window.__BAC__!.snapshot().selected),
  ).toEqual([3]);
});
