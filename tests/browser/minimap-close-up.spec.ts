import { expect, test, type Page } from "@playwright/test";

// #602: a double-click on the minimap moves the camera there and zooms in to
// a close-up (the starting view's zoom). A single click still keeps the zoom,
// and a double-click never zooms out.

const ENEMY_HQ = 6;

const level = (page: Page) => page.getByLabel("Zoom level");

/** Where an entity is drawn on the minimap, relative to the minimap's box. */
async function minimapPosition(page: Page, id: number) {
  const box = (await page.locator("#minimap").boundingBox())!;
  const { entity, map } = await page.evaluate((id) => {
    const state = window.__BAC__!.snapshot().state;
    return {
      entity: state.entities.find((e) => e.id === id)!,
      map: state.map,
    };
  }, id);
  return {
    x: (entity.x / (map.width * 1000)) * box.width,
    y: (entity.y / (map.height * 1000)) * box.height,
  };
}

/**
 * The simulation point at the centre of the battlefield view, derived from
 * where both headquarters are drawn (as in camera.spec.ts).
 */
async function viewCenter(page: Page) {
  const field = (await page.locator("#game").boundingBox())!;
  return page.evaluate(
    ({ cx, cy }) => {
      const bac = window.__BAC__!;
      const entities = bac.snapshot().state.entities;
      const a = entities.find((e) => e.id === 1)!,
        b = entities.find((e) => e.id === 6)!;
      const sa = bac.screenPoint(1)!,
        sb = bac.screenPoint(6)!;
      const scale = (sb.x - sa.x) / (b.x - a.x);
      return { x: a.x + (cx - sa.x) / scale, y: a.y + (cy - sa.y) / scale };
    },
    { cx: field.x + field.width / 2, cy: field.y + field.height / 2 },
  );
}

/** Distance, in tiles, from the view centre to a point given as fractions of the map. */
async function tilesFromCenter(page: Page, fx: number, fy: number) {
  const map = await page.evaluate(() => window.__BAC__!.snapshot().state.map);
  const c = await viewCenter(page);
  return (
    Math.hypot(c.x - fx * map.width * 1000, c.y - fy * map.height * 1000) / 1000
  );
}

/** Clicks Zoom in until it reports the closest zoom. */
async function zoomToMax(page: Page) {
  const zoomIn = page.getByRole("button", { name: "Zoom in", exact: true });
  for (let i = 0; i < 20; i++) {
    if ((await zoomIn.getAttribute("aria-disabled")) === "true") break;
    await zoomIn.click();
  }
}

let errors: string[];

test.beforeEach(async ({ page }) => {
  errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(3));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
});

test("a double-click on the minimap centres there and zooms in to the starting zoom; a single click keeps the zoom", async ({
  page,
}) => {
  const start = await level(page).textContent();
  await page.getByRole("button", { name: "Fit map", exact: true }).click();
  const overview = await level(page).textContent();
  expect(overview).not.toBe(start);

  const minimap = page.locator("#minimap");
  const box = (await minimap.boundingBox())!;
  await minimap.click({
    position: { x: box.width * 0.5, y: box.height * 0.5 },
  });
  await expect(level(page)).toHaveText(overview!);

  // An inner point, so the camera is not held back by the map edge at this zoom.
  await minimap.dblclick({
    position: { x: box.width * 0.4, y: box.height * 0.6 },
  });
  await expect(level(page)).toHaveText(start!);
  await expect.poll(() => tilesFromCenter(page, 0.4, 0.6)).toBeLessThan(1.5);
  // The minimap still only moves the camera.
  expect(
    await page.evaluate(() => window.__BAC__!.snapshot().selected),
  ).toEqual([]);
  expect(errors).toEqual([]);
});

test("a double-click keeps a closer zoom the player chose", async ({
  page,
}) => {
  await zoomToMax(page);
  await expect(level(page)).toHaveText("160%");
  const minimap = page.locator("#minimap");
  const box = (await minimap.boundingBox())!;
  await minimap.dblclick({
    position: { x: box.width * 0.6, y: box.height * 0.4 },
  });
  await expect.poll(() => tilesFromCenter(page, 0.6, 0.4)).toBeLessThan(1.5);
  await expect(level(page)).toHaveText("160%");
  expect(errors).toEqual([]);
});

test("a double-click whose first press set an armed Attack move destination does not zoom", async ({
  page,
}) => {
  const soldier = await page.evaluate(() => window.__BAC__!.screenPoint(3)!);
  await page.mouse.click(soldier.x, soldier.y);
  await page.getByRole("button", { name: "Fit map", exact: true }).click();
  const overview = await level(page).textContent();

  const attack = page.getByRole("button", { name: /^Attack move/ });
  await attack.click();
  await expect(attack).toHaveClass(/\bactive\b/);
  await page
    .locator("#minimap")
    .dblclick({ position: await minimapPosition(page, ENEMY_HQ) });
  await expect(attack).not.toHaveClass(/\bactive\b/);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.__BAC__!.snapshot().state.entities.find((e) => e.id === 3)!
            .order.type,
      ),
    )
    .toBe("attack-move");
  await expect(level(page)).toHaveText(overview!);
  expect(errors).toEqual([]);
});
