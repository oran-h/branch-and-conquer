import { expect, test, type Page } from "@playwright/test";

const PLAYER_HQ = 1;
const ENEMY_HQ = 6;
/** Simulation units to screen pixels at zoom 1 (40 px per 1000-unit tile). */
const WORLD_TO_SCREEN = 0.04;

type Point = { x: number; y: number };
type Rect = { left: number; top: number; width: number; height: number };

async function viewport(page: Page): Promise<Rect> {
  return page.locator("#game").evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  });
}

/** Derives the camera transform from where both headquarters appear on screen. */
async function cameraTransform(page: Page) {
  return page.evaluate(
    ([a, b]: [number, number]) => {
      const bac = window.__BAC__!;
      const entities = bac.snapshot().state.entities;
      const wa = entities.find((e) => e.id === a)!,
        wb = entities.find((e) => e.id === b)!;
      const sa = bac.screenPoint(a)!,
        sb = bac.screenPoint(b)!;
      const zoom =
        Math.hypot(sb.x - sa.x, sb.y - sa.y) /
        (Math.hypot(wb.x - wa.x, wb.y - wa.y) * 0.04);
      return { zoom, origin: sa, originWorld: { x: wa.x, y: wa.y } };
    },
    [PLAYER_HQ, ENEMY_HQ] as [number, number],
  );
}

async function toScreen(page: Page, world: Point): Promise<Point> {
  const t = await cameraTransform(page);
  return {
    x: t.origin.x + (world.x - t.originWorld.x) * WORLD_TO_SCREEN * t.zoom,
    y: t.origin.y + (world.y - t.originWorld.y) * WORLD_TO_SCREEN * t.zoom,
  };
}

/** Distance of a world point from the viewport center, as a fraction of the smaller side. */
async function offCenter(page: Page, world: Point) {
  const v = await viewport(page),
    p = await toScreen(page, world);
  return (
    Math.hypot(p.x - (v.left + v.width / 2), p.y - (v.top + v.height / 2)) /
    Math.min(v.width, v.height)
  );
}

function inside(p: Point, v: Rect) {
  return (
    p.x >= v.left &&
    p.x <= v.left + v.width &&
    p.y >= v.top &&
    p.y <= v.top + v.height
  );
}

test(
  "starts near the base, navigates by minimap, zooms out to the whole map, and keeps the view on resize",
  { tag: "@both-viewports" },
  async ({ page }) => {
    test.setTimeout(150000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/");
    await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
    await page.getByRole("button", { name: "Start skirmish" }).click();
    await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);

    // Starts at a readable zoom with the player's headquarters in view.
    expect((await cameraTransform(page)).zoom).toBeGreaterThan(0.85);
    const playerHq = await page.evaluate(
      (id) =>
        window.__BAC__!.snapshot().state.entities.find((e) => e.id === id)!,
      PLAYER_HQ,
    );
    expect(inside(await toScreen(page, playerHq), await viewport(page))).toBe(
      true,
    );

    // Zoom in so the camera can move freely, then navigate with the minimap.
    await page.locator("#game").hover();
    for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -200);
    const target = await page.evaluate(() =>
      window.__BAC__!.snapshot().state.map.deposits.find((d) => d.id === 3)!,
    );
    const map = await page.evaluate(() => window.__BAC__!.snapshot().state.map);
    const minimap = page.locator("#minimap");
    await expect(minimap).toBeVisible();
    const box = (await minimap.boundingBox())!;
    await minimap.click({
      position: {
        x: (target.x / (map.width * 1000)) * box.width,
        y: (target.y / (map.height * 1000)) * box.height,
      },
    });
    await expect.poll(() => offCenter(page, target)).toBeLessThan(0.08);
    // The minimap only moves the camera.
    expect(
      await page.evaluate(() => window.__BAC__!.snapshot().selected),
    ).toEqual([]);

    // Resizing keeps the current view instead of re-fitting the whole map.
    const size = page.viewportSize()!;
    await page.setViewportSize({
      width: size.width - 160,
      height: size.height - 100,
    });
    await expect.poll(() => offCenter(page, target)).toBeLessThan(0.08);
    await page.setViewportSize(size);

    // Zooming all the way out shows both headquarters.
    await page.locator("#game").hover();
    // Each wheel step zooms by 0.9; 18 steps go from the maximum zoom past the full-map fit.
    for (let i = 0; i < 18; i++) await page.mouse.wheel(0, 200);
    await expect
      .poll(async () => {
        const v = await viewport(page);
        const both = await page.evaluate(
          (ids) => ids.map((id) => window.__BAC__!.screenPoint(id)!),
          [PLAYER_HQ, ENEMY_HQ],
        );
        return both.every((p) => inside(p, v));
      })
      .toBe(true);

    expect(errors).toEqual([]);
  },
);
