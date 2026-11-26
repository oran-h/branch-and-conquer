import { expect, test, type Page } from "@playwright/test";
import type Phaser from "phaser";
import type { BattleScene } from "../../apps/web/src/game/BattleScene";

test("shows the forecast, then rain with its slowdown", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  const weather = page.locator("#weather");
  await expect(weather).toContainText("Clear · rain in");
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ path);
    view.state.tick = 2995;
  });
  await page.evaluate(() => window.__BAC__!.advance(10));
  await expect(weather).toContainText("Rain · −25% speed");
  await expect(weather).toHaveClass(/raining/);
  await page.screenshot({ path: info.outputPath("rain.png") });
  expect(errors).toEqual([]);
});

/**
 * How much the rain layer changes each corner of the battlefield viewport, read
 * from the game canvas itself (DOM panels over the canvas are not part of it):
 * the mean colour difference per corner patch with the layer shown and hidden.
 */
const cornerTint = (page: Page) =>
  page.evaluate(async () => {
    const renderer = "/src/game/create-renderer.ts";
    const { battle }: { battle: BattleScene } = await import(
      /* @vite-ignore */ renderer
    );
    const layer = (battle.children.list as Phaser.GameObjects.Graphics[]).find(
      (o) => o.depth === 20000,
    )!;
    const snap = () =>
      new Promise<ImageData>((resolve) => {
        battle.sys.game.renderer.snapshot((image) => {
          const img = image as HTMLImageElement;
          const canvas = new OffscreenCanvas(img.width, img.height);
          const context = canvas.getContext("2d")!;
          context.drawImage(img, 0, 0);
          resolve(context.getImageData(0, 0, img.width, img.height));
        });
      });
    layer.setVisible(true);
    const shown = await snap();
    layer.setVisible(false);
    const hidden = await snap();
    layer.setVisible(true);
    const camera = battle.cameras.main;
    const ratio = shown.width / battle.sys.game.scale.width;
    const size = 24,
      inset = 10;
    const corners = [
      [camera.x + inset, camera.y + inset],
      [camera.x + camera.width - inset - size, camera.y + inset],
      [camera.x + inset, camera.y + camera.height - inset - size],
      [
        camera.x + camera.width - inset - size,
        camera.y + camera.height - inset - size,
      ],
    ];
    return corners.map(([x, y]) => {
      let total = 0,
        count = 0;
      for (let dy = 0; dy < size; dy++)
        for (let dx = 0; dx < size; dx++) {
          const px = Math.floor((x! + dx) * ratio),
            py = Math.floor((y! + dy) * ratio);
          const i = (py * shown.width + px) * 4;
          for (let c = 0; c < 3; c++)
            total += Math.abs(shown.data[i + c]! - hidden.data[i + c]!);
          count += 3;
        }
      return total / count;
    });
  });

/**
 * A corner the rain does not cover is unchanged (0); a covered one changes by
 * several levels even over dark shroud. Measured: 3.6 to 12 when covered, 0
 * for each corner left out by the earlier zoom bug after Fit map or a resize.
 */
const COVERED = 2;

/** Starts a skirmish and pauses it in the first rain shower. */
async function rainingMatch(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ path);
    view.state.tick = 2999;
  });
  await page.evaluate(() => window.__BAC__!.advance(2));
  await expect(page.locator("#weather")).toHaveClass(/raining/);
}

for (const motion of ["no-preference", "reduce"] as const)
  test(`rain covers the whole battlefield after Fit map and a resize (${motion} motion)`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.emulateMedia({ reducedMotion: motion });
    await rainingMatch(page);
    // Default zoom: every corner is tinted.
    for (const tint of await cornerTint(page))
      expect(tint).toBeGreaterThan(COVERED);
    // The strategic overview zooms far out; rain still reaches every corner.
    await page.getByRole("button", { name: "Fit map" }).click();
    await page.waitForFunction(() => window.__BAC__!.viewDrawn());
    for (const tint of await cornerTint(page))
      expect(tint).toBeGreaterThan(COVERED);
    // A resize changes the viewport size and the fitted zoom.
    const size = page.viewportSize()!;
    await page.setViewportSize({
      width: Math.round(size.width * 0.85),
      height: Math.round(size.height * 0.9),
    });
    await page.waitForFunction(() => window.__BAC__!.viewDrawn());
    for (const tint of await cornerTint(page))
      expect(tint).toBeGreaterThan(COVERED);
    expect(errors).toEqual([]);
  });

test("announces weather changes without announcing the countdown", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  const weather = page.locator("#weather");
  const status = page.locator("#weather-announcement");
  await expect(weather).not.toHaveAttribute("role", "status");
  await expect(status).toHaveAttribute("role", "status");
  await expect(status).toBeEmpty();

  const goTo = (tick: number) =>
    page.evaluate(async (tick) => {
      const path = "/src/game/session.ts";
      const { view } = await import(/* @vite-ignore */ path);
      view.state.tick = tick;
    }, tick);

  await goTo(3000);
  await expect(status).toHaveText(
    "Rain started. Ground units move 25% slower.",
  );
  await expect(weather).toHaveText("☂ Rain · −25% speed · 00:45");
  await status.evaluate((element) => {
    element.dataset.changed = "false";
    new MutationObserver(() => {
      element.dataset.changed = "true";
    }).observe(element, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  });
  await goTo(3020);
  await expect(weather).toHaveText("☂ Rain · −25% speed · 00:44");
  await expect(status).toHaveAttribute("data-changed", "false");

  await goTo(3900);
  await expect(status).toHaveText("Rain ended.");
  await expect(weather).toHaveText("☀ Clear · rain in 02:30");
  await status.evaluate((element) => {
    element.dataset.changed = "false";
  });
  await goTo(3920);
  await expect(weather).toHaveText("☀ Clear · rain in 02:29");
  await expect(status).toHaveAttribute("data-changed", "false");
});
