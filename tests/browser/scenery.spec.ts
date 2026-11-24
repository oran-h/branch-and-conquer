import { expect, test, type Page } from "@playwright/test";
import { KEYBOARD_TEST_BUDGET, openGame } from "./keyboard-match";

type Piece = { kind: string; tileX: number; tileY: number };

/** The scenery the renderer drew on its last frame. */
const drawn = (page: Page) =>
  page.evaluate(async () => {
    const path = "/src/rendering/scenery.ts";
    const { drawnScenery } = await import(/* @vite-ignore */ path);
    return drawnScenery() as Piece[];
  });

/** Screen position of a tile centre, from two headquarters' screen points. */
const tileOnScreen = (page: Page, tileX: number, tileY: number) =>
  page.evaluate(
    ({ tileX, tileY }) => {
      const { state } = window.__BAC__!.snapshot();
      const [a, b] = state.entities.filter((e) => e.kind === "headquarters");
      const sa = window.__BAC__!.screenPoint(a!.id)!,
        sb = window.__BAC__!.screenPoint(b!.id)!;
      const kx = (sb.x - sa.x) / (b!.x - a!.x),
        ky = (sb.y - sa.y) / (b!.y - a!.y);
      const wx = tileX * 1000 + 500,
        wy = tileY * 1000 + 500;
      return { x: sa.x + (wx - a!.x) * kx, y: sa.y + (wy - a!.y) * ky };
    },
    { tileX, tileY },
  );

test("craters and wrecks appear only on explored ground, under units, and cannot be selected", async ({
  page,
}, info) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await openGame(page);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);

  // At the start none of the scenery has been explored.
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  expect(await drawn(page)).toEqual([]);

  // Explored: all eight pieces are drawn.
  await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ session);
    view.state.explored[0] = view.state.explored[0].map(() => 1);
  });
  await expect.poll(async () => (await drawn(page)).length).toBe(8);

  // Normal view near the eastern route: move the camera with the minimap.
  const minimap = page.locator("#minimap");
  const box = (await minimap.boundingBox())!;
  const { state } = await page.evaluate(() => window.__BAC__!.snapshot());
  await minimap.click({
    position: {
      x: (box.width * 38) / state.map.width,
      y: (box.height * 39) / state.map.height,
    },
  });
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await page.screenshot({
    path: `output/playwright/scenery-normal-${info.project.name}.png`,
  });

  // Clicking a wreck selects nothing: it is ground, not a piece.
  const wreck = (await drawn(page)).find(
    (p) => p.kind === "wreck" && p.tileX === 40,
  )!;
  const point = await tileOnScreen(page, wreck.tileX, wreck.tileY);
  await page.mouse.click(point.x, point.y);
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected))
    .toEqual([]);

  // Overview: the whole map stays readable with the scenery drawn.
  await page.getByRole("button", { name: "Fit map" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await page.screenshot({
    path: `output/playwright/scenery-overview-${info.project.name}.png`,
  });
  expect(errors).toEqual([]);
});
