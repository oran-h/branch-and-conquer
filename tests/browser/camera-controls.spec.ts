import { expect, test, type Page } from "@playwright/test";
import { restartFromPause } from "./match-controls";

async function drawnView(page: Page) {
  return page.evaluate(() => {
    const game = window.__BAC__!;
    const { entities, map } = game.snapshot().state;
    const a = entities.find((e) => e.id === 1)!;
    const b = entities.find((e) => e.id === 6)!;
    const pa = game.screenPoint(a.id)!;
    const pb = game.screenPoint(b.id)!;
    const scale = (pb.x - pa.x) / (b.x - a.x);
    const point = (x: number, y: number) => ({
      x: pa.x + (x - a.x) * scale,
      y: pa.y + (y - a.y) * scale,
    });
    return {
      zoom: scale / 0.04,
      corners: [point(0, 0), point(map.width * 1000, map.height * 1000)],
    };
  });
}

async function expectOverview(page: Page) {
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  const { corners, zoom } = await drawnView(page);
  const field = (await page.locator("#game canvas").boundingBox())!;
  expect(corners[0]!.x).toBeGreaterThan(field.x);
  expect(corners[0]!.y).toBeGreaterThan(field.y);
  expect(corners[1]!.x).toBeLessThan(field.x + field.width);
  expect(corners[1]!.y).toBeLessThan(field.y + field.height);
  expect((corners[0]!.x + corners[1]!.x) / 2).toBeCloseTo(
    field.x + field.width / 2,
    1,
  );
  expect((corners[0]!.y + corners[1]!.y) / 2).toBeCloseTo(
    field.y + field.height / 2,
    1,
  );
  await expect(page.getByLabel("Zoom level")).toHaveText(
    `${Math.round(zoom * 100)}%`,
  );
}

async function startPaused(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  const controls = page.getByRole("group", { name: "Camera controls" });
  await expect(page.locator("#camera-controls")).toBeHidden();
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  await expect(controls).toBeVisible();
  const zoomIn = controls.getByRole("button", { name: "Zoom in", exact: true });
  const zoomOut = controls.getByRole("button", {
    name: "Zoom out",
    exact: true,
  });
  const fit = controls.getByRole("button", { name: "Fit map", exact: true });
  const level = page.getByLabel("Zoom level");
  await expect(level).toHaveText("100%");

  // Population sits in the topbar, and the minimap + camera controls dock inside the sidebar.
  const topbar = (await page.locator(".topbar").boundingBox())!;
  const pop = (await page.locator(".topbar #population").boundingBox())!;
  expect(pop.y).toBeGreaterThanOrEqual(topbar.y);
  expect(pop.y + pop.height).toBeLessThanOrEqual(topbar.y + topbar.height);
  const sidebarBox = (await page.locator(".sidebar").boundingBox())!;
  const minimapPanelBox = (await page
    .locator(".sidebar .minimap-panel")
    .boundingBox())!;
  const minimapBox = (await page.locator("#minimap").boundingBox())!;
  const controlsBox = (await controls.boundingBox())!;
  expect(minimapPanelBox.x).toBeGreaterThanOrEqual(sidebarBox.x);
  expect(minimapPanelBox.x + minimapPanelBox.width).toBeLessThanOrEqual(
    sidebarBox.x + sidebarBox.width + 1,
  );
  expect(controlsBox.x).toBeGreaterThanOrEqual(
    minimapBox.x + minimapBox.width - 1,
  );

  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  await page.getByRole("button", { name: /^Pause/ }).click();
  const snapshot = () => page.evaluate(() => window.__BAC__!.snapshot());
  const frozen = await snapshot();
  return { controls, zoomIn, zoomOut, fit, level, snapshot, frozen, errors };
}

test("camera buttons support keyboard use and preserve focus at both limits", async ({
  page,
}, info) => {
  test.setTimeout(120000);
  const { zoomIn, zoomOut, fit, level, snapshot, frozen, errors } =
    await startPaused(page);

  // Tab reaches each action, and Enter/Space operate it without toggling pause.
  await zoomOut.focus();
  await page.keyboard.press("Tab");
  await expect(zoomIn).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(level).toHaveText("110%");
  await expect(page.locator("#paused-banner")).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(fit).toBeFocused();
  await page.keyboard.press("Space");
  await expectOverview(page);
  expect(await snapshot()).toEqual(frozen);

  await zoomIn.focus();
  for (
    let i = 0;
    i < 40 && (await zoomIn.getAttribute("aria-disabled")) !== "true";
    i++
  )
    await page.keyboard.press("Enter");
  await expect(level).toHaveText("160%");
  await expect(zoomIn).toBeDisabled();
  await expect(zoomIn).toBeFocused();
  await page.keyboard.press("Space");
  await expect(level).toHaveText("160%");
  await expect(zoomIn).toBeFocused();
  await expect(page.locator("#paused-banner")).toBeVisible();

  await zoomOut.focus();
  for (
    let i = 0;
    i < 60 && (await zoomOut.getAttribute("aria-disabled")) !== "true";
    i++
  )
    await page.keyboard.press("Enter");
  await expect(zoomOut).toBeDisabled();
  const minimumLevel = await level.textContent();
  await expect(zoomOut).toBeFocused();
  await page.keyboard.press("Space");
  await expect(level).toHaveText(minimumLevel!);
  await expect(page.locator("#paused-banner")).toBeVisible();
  expect(await snapshot()).toEqual(frozen);
  await page.screenshot({ path: info.outputPath("keyboard-zoom-limit.png") });

  await page.keyboard.press("Tab");
  await expect(zoomIn).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(fit).toBeFocused();
  await page.keyboard.press("Enter");
  await expectOverview(page);
  expect(await snapshot()).toEqual(frozen);
  expect(errors).toEqual([]);
});

test("overview follows resize until manual zoom and resets with the match", async ({
  page,
}, info) => {
  test.setTimeout(120000);
  const { fit, zoomIn, level, snapshot, frozen, errors } =
    await startPaused(page);
  await fit.click();
  await expectOverview(page);
  const size = page.viewportSize()!;
  await page.setViewportSize({
    width: size.width - 220,
    height: size.height - 140,
  });
  await expectOverview(page);
  await page.setViewportSize(size);
  await expectOverview(page);
  await page.screenshot({ path: info.outputPath("fit-map.png") });

  // Wheel input updates the indicator and leaves automatic fit-on-resize.
  const field = (await page.locator("#game canvas").boundingBox())!;
  const beforeWheel = (await drawnView(page)).zoom;
  await page.mouse.move(field.x + 90, field.y + 90);
  await page.mouse.wheel(0, -200);
  await expect
    .poll(async () => (await drawnView(page)).zoom)
    .toBeCloseTo(beforeWheel * 1.1, 5);
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  const manualZoom = (await drawnView(page)).zoom;
  await expect(level).toHaveText(`${Math.round(manualZoom * 100)}%`);
  await page.setViewportSize({
    width: size.width - 220,
    height: size.height - 140,
  });
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  expect((await drawnView(page)).zoom).toBeCloseTo(manualZoom, 5);
  await page.setViewportSize(size);
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  expect(await snapshot()).toEqual(frozen);

  await restartFromPause(page);
  await expect(level).toHaveText("100%");
  await expect(zoomIn).toBeEnabled();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.getByRole("button", { name: "Main menu", exact: true }).click();
  await expect(page.locator("#leave-match-dialog")).toBeVisible();
  await page.locator("#leave-match-confirm").click();
  await expect(page.locator("#camera-controls")).toBeHidden();
  expect(errors).toEqual([]);
});
