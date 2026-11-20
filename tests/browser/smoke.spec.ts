import { expect, test } from "@playwright/test";

test("native desktop journey: menu, settings, orders, pause, camera and reset", async ({
  page,
}, info) => {
  test.setTimeout(200000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  const menu = page.getByRole("navigation", { name: "Main menu" });
  await menu.getByRole("button", { name: "How to play" }).click();
  await expect(page.getByRole("dialog")).toContainText("Field manual");
  await page.keyboard.press("Escape");
  expect(await page.evaluate(() => window.__BAC__!.snapshot().state.tick)).toBe(
    0,
  );

  await menu.getByRole("button", { name: "Settings" }).click();
  await page.getByLabel("Sound effects").uncheck();
  await expect(page.getByRole("slider", { name: "Volume" })).toBeDisabled();
  await page.getByLabel("Sound effects").check();
  await page.getByRole("slider", { name: "Volume" }).fill("35");
  await page.getByText("Fast", { exact: true }).click();
  expect(
    await page.evaluate(() =>
      JSON.parse(localStorage.getItem("bac-settings")!),
    ),
  ).toMatchObject({ sound: true, volume: 35, panSpeed: "fast" });
  await page.keyboard.press("Escape");
  const fullscreen = menu.getByRole("button", { name: /full screen/i });
  await fullscreen.click();
  await expect
    .poll(() => page.evaluate(() => !!document.fullscreenElement))
    .toBe(true);
  await fullscreen.click();
  await expect
    .poll(() => page.evaluate(() => !!document.fullscreenElement))
    .toBe(false);

  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  await expect(page.locator("#selection-title")).toHaveText("Headquarters");
  await page.locator("#produce-soldier").click();
  await page.getByRole("button", { name: "Select combat units" }).click();
  await expect(page.locator("#portrait")).toHaveAttribute(
    "data-portrait",
    "soldier-0",
  );
  await expect(page.locator("#portrait")).toBeVisible();
  const unit = await page.evaluate(() => window.__BAC__!.screenPoint(3)!);
  await page.mouse.click(unit.x + 100, unit.y - 30, { button: "right" });
  await expect(page.locator("#message")).toHaveText("Order acknowledged.");
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window
            .__BAC__!.snapshot()
            .state.entities.filter(
              (e) => [3, 4, 5].includes(e.id) && e.order.type === "move",
            ).length,
      ),
    )
    .toBe(3);

  const hint = page.locator("#toggle-control-hint");
  await hint.focus();
  await page.keyboard.press("Space");
  await expect(page.locator("#control-hint")).toBeHidden();
  await expect(page.locator("#paused-banner")).toBeHidden();
  await page.keyboard.press("Enter");
  await expect(page.locator("#control-hint")).toBeVisible();
  await page.getByRole("button", { name: /^Pause/ }).click();
  const tick = await page.evaluate(() => window.__BAC__!.snapshot().state.tick);
  await page.waitForTimeout(250);
  expect(await page.evaluate(() => window.__BAC__!.snapshot().state.tick)).toBe(
    tick,
  );
  const selected = await page.evaluate(
    () => window.__BAC__!.snapshot().selected,
  );
  await page
    .locator("#paused-banner")
    .getByRole("button", { name: "Settings" })
    .click();
  await expect(page.getByRole("slider", { name: "Volume" })).toHaveValue("35");
  await page.keyboard.press("Escape");
  await expect(page.locator("#paused-banner")).toBeVisible();
  expect(
    await page.evaluate(() => window.__BAC__!.snapshot().selected),
  ).toEqual(selected);
  await page.getByRole("button", { name: /^Resume/ }).click();
  const canvas = page.locator("#game canvas");
  await canvas.hover({ position: { x: 10, y: 10 } });
  const before = await page.evaluate(async () => {
    const path = "/src/game/create-renderer.ts";
    const { battle } = await import(/* @vite-ignore */ path);
    return battle.cameras.main.zoom as number;
  });
  await page.mouse.wheel(0, -100);
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const path = "/src/game/create-renderer.ts";
        const { battle } = await import(/* @vite-ignore */ path);
        return battle.cameras.main.zoom as number;
      }),
    )
    .toBeCloseTo(Math.min(1.6, before * 1.1), 5);
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  const size = page.viewportSize()!;
  await page.setViewportSize({
    width: size.width - 100,
    height: size.height - 80,
  });
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await expect(canvas).toBeVisible();
  await page.setViewportSize(size);
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await page.screenshot({ path: info.outputPath("native-smoke.png") });
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.getByRole("button", { name: "Main menu", exact: true }).click();
  await expect(menu).toBeVisible();
  const fresh = await page.evaluate(() => window.__BAC__!.snapshot());
  expect(fresh.state.tick).toBe(0);
  expect(fresh.selected).toEqual([]);
  expect(fresh.state.players[0].produced).toBe(0);
  expect(errors).toEqual([]);
});
