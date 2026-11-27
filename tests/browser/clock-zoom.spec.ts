import { expect, test, type Page } from "@playwright/test";
import { restartFromPause } from "./match-controls";
import { wheelZoomFactor } from "../../apps/web/src/camera/wheel-zoom";

/** One wheel event's zoom factor (#500): `deltaY` > 0 zooms out. */
const wheelStep = (deltaY: number) =>
  wheelZoomFactor({ deltaX: 0, deltaY, deltaMode: 0 });

/** Read the drawn camera transform using the fixed headquarters positions. */
async function transform(page: Page) {
  return page.evaluate(() => {
    const game = window.__BAC__!;
    const entities = game.snapshot().state.entities;
    const a = entities.find((e) => e.id === 1)!;
    const b = entities.find((e) => e.id === 6)!;
    const pa = game.screenPoint(a.id)!;
    const pb = game.screenPoint(b.id)!;
    return {
      origin: pa,
      world: { x: a.x, y: a.y },
      scale: (pb.x - pa.x) / (b.x - a.x),
    };
  });
}

async function worldAt(page: Page, point: { x: number; y: number }) {
  const t = await transform(page);
  return {
    x: t.world.x + (point.x - t.origin.x) / t.scale,
    y: t.world.y + (point.y - t.origin.y) / t.scale,
  };
}

test("horizontal wheel scrolling stops at both map edges when zoomed in", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());

  const canvas = (await page.locator("#game canvas").boundingBox())!;
  const middle = {
    x: canvas.x + canvas.width / 2,
    y: canvas.y + canvas.height / 2,
  };
  await page.mouse.move(middle.x, middle.y);
  const startScale = (await transform(page)).scale;
  await page.mouse.wheel(0, -200);
  await expect
    .poll(async () => (await transform(page)).scale)
    .toBeGreaterThan(startScale);

  const { scale } = await transform(page);
  const mapWidth = await page.evaluate(
    () => window.__BAC__!.snapshot().state.map.width * 1000,
  );
  const minimap = page.locator("#minimap");
  const mini = (await minimap.boundingBox())!;

  const edges = [
    { direction: -1, mapEdgeX: 0, canvasEdgeX: canvas.x, minimapX: 10 },
    {
      direction: 1,
      mapEdgeX: mapWidth,
      canvasEdgeX: canvas.x + canvas.width,
      minimapX: mini.width - 10,
    },
  ];
  for (const { direction, mapEdgeX, canvasEdgeX, minimapX } of edges) {
    const edgeOffset = async () => {
      const { origin, world, scale } = await transform(page);
      const mapEdge = origin.x + (mapEdgeX - world.x) * scale;
      return direction * (canvasEdgeX - mapEdge);
    };
    await minimap.click({ position: { x: minimapX, y: mini.height / 2 } });
    await page.mouse.move(middle.x, middle.y);
    await expect.poll(edgeOffset).toBeCloseTo(0, 0);

    await page.mouse.wheel(-direction * 80, 0);
    await expect.poll(edgeOffset).toBeCloseTo(-40, 0);

    // Reach the edge, then keep scrolling outward.
    for (let i = 0; i < 4; i++) await page.mouse.wheel(direction * 80, 0);
    await expect.poll(edgeOffset).toBeCloseTo(0, 0);
    expect((await transform(page)).scale).toBeCloseTo(scale, 7);

    // A single inward step moves the view immediately after the overscroll.
    await page.mouse.wheel(-direction * 80, 0);
    await expect.poll(edgeOffset).toBeCloseTo(-40, 0);
  }
});

test("clock stays in the header and wheel zoom stays centered across the battlefield", async ({
  page,
}, info) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());

  const clock = page.locator(".topbar #match-time");
  await expect(clock).toBeVisible();
  await expect(page.locator("#match-time")).toHaveCount(1);
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  const clockBox = (await clock.boundingBox())!;
  await page.locator(".sidebar").evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  const sidebar = (await page.locator(".sidebar").boundingBox())!;
  const beforeUiWheel = (await transform(page)).scale;
  await page.mouse.move(
    sidebar.x + sidebar.width / 2,
    sidebar.y + sidebar.height / 2,
  );
  await page.mouse.wheel(0, 300);
  expect((await transform(page)).scale).toBe(beforeUiWheel);
  await expect(clock).toBeVisible();
  expect((await clock.boundingBox())!.y).toBe(clockBox.y);

  await page.screenshot({ path: info.outputPath("persistent-clock.png") });

  await page.evaluate(() => window.__BAC__!.advance(40));
  await page.getByRole("button", { name: /^Pause/ }).click();
  const pausedTick = await page.evaluate(
    () => window.__BAC__!.snapshot().state.tick,
  );
  const seconds = Math.floor(pausedTick / 20);
  const formatted = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  await expect(clock).toHaveText(formatted);
  await page.waitForTimeout(250);
  await expect(clock).toHaveText(formatted);
  expect(await page.evaluate(() => window.__BAC__!.snapshot().state.tick)).toBe(
    pausedTick,
  );
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();

  const minimap = page.locator("#minimap");
  const mini = (await minimap.boundingBox())!;
  await minimap.click({ position: { x: mini.width / 2, y: mini.height / 2 } });
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  const canvas = (await page.locator("#game canvas").boundingBox())!;
  const points = [
    { x: canvas.x + 100, y: canvas.y + 100 },
    { x: canvas.x + canvas.width - 100, y: canvas.y + 100 },
    { x: canvas.x + 170, y: canvas.y + canvas.height - 170 },
    { x: canvas.x + canvas.width - 210, y: canvas.y + canvas.height - 170 },
  ];
  // Wherever the pointer is, the wheel zooms around the middle of the view
  // (#500): the battlefield point at the center stays at the center.
  const middle = {
    x: canvas.x + canvas.width / 2,
    y: canvas.y + canvas.height / 2,
  };
  for (const point of points) {
    await page.mouse.move(point.x, point.y);
    const anchor = await worldAt(page, middle);
    const before = (await transform(page)).scale;
    await page.mouse.wheel(0, -200);
    await expect
      .poll(async () => (await transform(page)).scale)
      .toBeCloseTo(before * wheelStep(-200), 7);
    await page.waitForFunction(() => window.__BAC__!.viewDrawn());
    const after = await worldAt(page, middle);
    expect(Math.abs(after.x - anchor.x)).toBeLessThan(2);
    expect(Math.abs(after.y - anchor.y)).toBeLessThan(2);
  }
  // A mostly sideways scroll pans even when it has some vertical drift.
  const sideways = (await transform(page)).scale;
  const centerBefore = await worldAt(page, middle);
  await page.mouse.wheel(40, 10);
  await expect
    .poll(async () => (await worldAt(page, middle)).x)
    .toBeGreaterThan(centerBefore.x);
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  expect((await transform(page)).scale).toBeCloseTo(sideways, 7);

  // A corner is reachable through the minimap at close zoom; H still returns home.
  await minimap.click({
    position: { x: mini.width - 10, y: mini.height - 10 },
  });
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  const cornerTransform = await transform(page);
  const map = await page.evaluate(() => window.__BAC__!.snapshot().state.map);
  const corner = {
    x:
      cornerTransform.origin.x +
      ((map.width - 0.5) * 1000 - cornerTransform.world.x) *
        cornerTransform.scale,
    y:
      cornerTransform.origin.y +
      ((map.height - 0.5) * 1000 - cornerTransform.world.y) *
        cornerTransform.scale,
  };
  expect(corner.x).toBeGreaterThanOrEqual(canvas.x);
  expect(corner.x).toBeLessThanOrEqual(canvas.x + canvas.width);
  expect(corner.y).toBeGreaterThanOrEqual(canvas.y);
  expect(corner.y).toBeLessThanOrEqual(canvas.y + canvas.height);
  await page.keyboard.press("h");
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  const home = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  expect(home.x).toBeGreaterThanOrEqual(canvas.x);
  expect(home.x).toBeLessThanOrEqual(canvas.x + canvas.width);
  await page.screenshot({ path: info.outputPath("mouse-centered-zoom.png") });

  // Zooming out at the left camera bound may move the world under the mouse.
  // The wheel handler must update the preview and the native click together.
  await page.mouse.click(home.x, home.y);
  await page.locator("#production-group-toggle-buildings").click();
  await page.locator("#build-turret").click();
  const beforePlacement = await transform(page);
  // Tile (13, 39): open ground 5 tiles east of the blue headquarters (8, 37)
  // on the 72×48 map (#137), inside a block of valid Turret sites, so the
  // tile under the pointer after the zoom can be built on too.
  const pointer = {
    x:
      beforePlacement.origin.x +
      (13500 - beforePlacement.world.x) * beforePlacement.scale,
    y:
      beforePlacement.origin.y +
      (39500 - beforePlacement.world.y) * beforePlacement.scale,
  };
  await page.mouse.move(pointer.x, pointer.y);
  await expect(page.locator("#message")).toHaveText(
    "Left click to build the Turret.",
  );
  await page.mouse.wheel(0, 200);
  await expect
    .poll(async () => (await transform(page)).scale)
    .toBeCloseTo(beforePlacement.scale * wheelStep(200), 7);
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  const clickedWorld = await worldAt(page, pointer);
  const clickedTile = {
    tileX: Math.floor(Math.round(clickedWorld.x) / 1000),
    tileY: Math.floor(Math.round(clickedWorld.y) / 1000),
  };
  expect(clickedTile).not.toEqual({ tileX: 13, tileY: 39 });
  const preview = await page.evaluate(async () => {
    const path = "/src/input/building.ts";
    const { hoveredTile } = await import(/* @vite-ignore */ path);
    return hoveredTile();
  });
  expect(preview).toEqual(clickedTile);
  await expect(page.locator("#message")).toHaveText(
    "Left click to build the Turret.",
  );
  await page.mouse.click(pointer.x, pointer.y);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const turret = window
          .__BAC__!.snapshot()
          .state.entities.find((e) => e.kind === "turret");
        return turret
          ? {
              tileX: Math.floor(turret.x / 1000),
              tileY: Math.floor(turret.y / 1000),
            }
          : null;
      }),
    )
    .toEqual(clickedTile);
  await page.screenshot({ path: info.outputPath("placement-after-zoom.png") });
  await page.getByRole("button", { name: /^Pause/ }).click();
  await restartFromPause(page);
  await expect(clock).toHaveText("00:00");
  expect(errors).toEqual([]);
});
