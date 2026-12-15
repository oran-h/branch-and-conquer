import { expect, test, type Page } from "@playwright/test";
import { exploreBattlefield } from "./fog";

const palette = { friendly: [198, 239, 255], opponent: [255, 221, 171] };

function markerPixels(page: Page, screenshot?: Buffer) {
  return page.evaluate(
    async ({ data, palette }) => {
      const canvas = document.querySelector<HTMLCanvasElement>("#minimap")!;
      let pixels = canvas
        .getContext("2d")!
        .getImageData(0, 0, canvas.width, canvas.height).data;
      if (data) {
        const decoded = await fetch(`data:image/png;base64,${data}`);
        const image = await createImageBitmap(await decoded.blob());
        const context = new OffscreenCanvas(
          image.width,
          image.height,
        ).getContext("2d")!;
        context.drawImage(image, 0, 0);
        pixels = context.getImageData(0, 0, image.width, image.height).data;
      }
      let friendly = 0;
      let opponent = 0;
      for (let index = 0; index < pixels.length; index += 4) {
        if (
          palette.friendly.every((channel, n) => channel === pixels[index + n])
        )
          friendly++;
        if (
          palette.opponent.every((channel, n) => channel === pixels[index + n])
        )
          opponent++;
      }
      return Math.min(friendly, opponent);
    },
    { data: screenshot?.toString("base64"), palette },
  );
}

test("the paused minimap and battlefield use the persistent team marker setting", async ({
  page,
}) => {
  test.setTimeout(240000);
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  // Staged: both teams' markers are counted, so the opponent must be visible
  // through fog of war (#51), as if already scouted.
  await exploreBattlefield(page);
  await page.locator("#game").hover();
  const zoomLevel = page.getByLabel("Zoom level");
  await expect(zoomLevel).toHaveText("100%");
  for (let i = 0; i < 9; i++) await page.mouse.wheel(0, 200);
  await expect(zoomLevel).toHaveText("42%");
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await page.getByRole("button", { name: /^Pause/ }).click();
  const tick = await page.evaluate(() => window.__BAC__!.snapshot().state.tick);
  expect(await markerPixels(page)).toBe(0);

  const openSettings = () => page.locator("#pause-settings").click();
  const closeSettings = () =>
    page.getByRole("button", { name: /^Done/ }).click();
  await openSettings();
  const marks = page.getByRole("checkbox", {
    name: "High-contrast team markers",
  });
  await expect(marks).not.toBeChecked();
  await expect(marks).toHaveAccessibleDescription(
    "Circle for your forces. Diamond for the opponent.",
  );
  await marks.focus();
  await page.keyboard.press("Space");
  await expect(marks).toBeChecked();
  // Read the minimap after the dialog's backdrop blur is gone. The match
  // underneath remains paused, so a settings change alone must redraw it.
  await closeSettings();
  // SwiftShader readback at 1920×1080 previously finished after the old 5 s
  // poll window even when the updated minimap is already visible.
  await expect
    .poll(() => markerPixels(page), { timeout: 40000 })
    .toBeGreaterThan(15);
  expect(await page.evaluate(() => window.__BAC__!.snapshot().state.tick)).toBe(
    tick,
  );
  await openSettings();
  await marks.uncheck();
  await closeSettings();
  await expect.poll(() => markerPixels(page), { timeout: 40000 }).toBe(0);
  await openSettings();
  await marks.check();
  await closeSettings();
  await page.getByRole("button", { name: /^Resume/ }).click();
  const battlefield = await page.locator("#game canvas").screenshot({
    path: test.info().outputPath("team-markers.png"),
  });
  expect(await markerPixels(page, battlefield)).toBeGreaterThan(20);
  await page.addStyleTag({
    content: "#game canvas, #minimap { filter: grayscale(1) }",
  });
  await page.screenshot({
    path: test.info().outputPath("team-markers-grayscale.png"),
  });
  await page.reload();
  await page.locator("#menu-settings").click();
  await expect(marks).toBeChecked();
});
