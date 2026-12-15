import { expect, test } from "@playwright/test";
import { selectBattlefield } from "./menu-helpers";

// The minimap keeps its drawing's proportions at both sizes (#786). At
// 1366×768 the panel caps its height, which used to stretch the 3:2 drawing
// about 1.45 times sideways. The canvas also has to fill the room it has:
// Copper Spring's 40×28 map draws a 160×112 canvas, smaller than the dock at
// 1920×1080, and must still grow to the dock's width or the height cap.

// Verdant Divide (the default) is 72 tiles wide; Copper Spring is 40.
for (const [map, tiles] of [
  ["verdant-divide", 72],
  ["copper-spring", 40],
] as const) {
  test(`draws the ${map} minimap unstretched and as large as the dock allows`, async ({
    page,
  }) => {
    await page.goto("/");
    await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
    await selectBattlefield(page, map);
    await page.getByRole("button", { name: "Start skirmish" }).click();
    await page.waitForFunction(() => window.__BAC__!.viewDrawn());
    await expect
      .poll(() =>
        page.evaluate(() => window.__BAC__!.snapshot().state.map.width),
      )
      .toBe(tiles);
    await expect(page.locator("#camera-controls")).toBeVisible();

    const geometry = await page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>("#minimap")!;
      const style = getComputedStyle(canvas);
      const rect = canvas.getBoundingClientRect();
      const insetX =
        parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth);
      const insetY =
        parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
      const dock = canvas.parentElement!;
      const dockRect = dock.getBoundingClientRect();
      const controls = document
        .querySelector("#camera-controls")!
        .getBoundingClientRect();
      const gap = parseFloat(getComputedStyle(dock).columnGap) || 0;
      return {
        drawing: canvas.width / canvas.height,
        shown: (rect.width - insetX) / (rect.height - insetY),
        width: rect.width,
        height: rect.height,
        room: controls.left - gap - dockRect.left,
        maxHeight: parseFloat(style.maxHeight),
        left: rect.left,
        right: rect.right,
        dockLeft: dockRect.left,
        controlsLeft: controls.left,
      };
    });

    // Not stretched: the displayed ratio matches the drawing.
    expect(Math.abs(geometry.shown / geometry.drawing - 1)).toBeLessThan(0.01);
    // As large as allowed: it reaches either the available width or the cap.
    expect(
      Math.max(
        geometry.width / geometry.room,
        geometry.height / geometry.maxHeight,
      ),
    ).toBeGreaterThan(0.97);
    // Inside the dock and clear of the camera controls.
    expect(geometry.left).toBeGreaterThanOrEqual(geometry.dockLeft - 1);
    expect(geometry.right).toBeLessThanOrEqual(geometry.controlsLeft + 1);
  });
}
