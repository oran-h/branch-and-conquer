import { expect, test } from "@playwright/test";

// The minimap keeps its drawing's proportions at both sizes (#786). At
// 1366×768 the panel caps its height, which used to stretch the 3:2 drawing
// about 1.45 times sideways; now the canvas narrows and stays centred, clear
// of the camera controls beside it.

test("draws the minimap without stretching it", async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await expect(page.locator("#camera-controls")).toBeVisible();

  const geometry = await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>("#minimap")!;
    const style = getComputedStyle(canvas);
    const rect = canvas.getBoundingClientRect();
    const insetX =
      parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth);
    const insetY =
      parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
    const dock = canvas.parentElement!.getBoundingClientRect();
    const controls = document
      .querySelector("#camera-controls")!
      .getBoundingClientRect();
    return {
      drawing: canvas.width / canvas.height,
      shown: (rect.width - insetX) / (rect.height - insetY),
      left: rect.left,
      right: rect.right,
      dockLeft: dock.left,
      controlsLeft: controls.left,
    };
  });

  expect(Math.abs(geometry.shown / geometry.drawing - 1)).toBeLessThan(0.01);
  expect(geometry.left).toBeGreaterThanOrEqual(geometry.dockLeft - 1);
  expect(geometry.right).toBeLessThanOrEqual(geometry.controlsLeft + 1);
});
