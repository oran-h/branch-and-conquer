import { expect, test, type Page } from "@playwright/test";
import { DEFINITIONS } from "../../packages/content/src/index";
import { KEYBOARD_TEST_BUDGET, openGame, ui } from "./keyboard-match";

type Ring = { range: number; x: number; y: number };

/** The range rings the renderer drew on its last frame. */
const rings = (page: Page) =>
  page.evaluate(async () => {
    const path = "/src/rendering/range-rings.ts";
    const { drawnRangeRings } = await import(/* @vite-ignore */ path);
    return drawnRangeRings() as Ring[];
  });
const sentinels = (page: Page) =>
  page.evaluate(() =>
    window
      .__BAC__!.snapshot()
      .state.entities.filter((e) => e.owner === 0 && e.kind === "soldier")
      .map((e) => ({ id: e.id, x: e.x, y: e.y })),
  );
/** Ring centers rounded to a tenth of a tile, sorted, to compare with units. */
const centers = (points: { x: number; y: number }[]) =>
  points.map((p) => `${Math.round(p.x / 100)},${Math.round(p.y / 100)}`).sort();

test("each selected unit shows a faint ring of its own range, centered on itself", async ({
  page,
}, info) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await openGame(page);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  expect(await rings(page)).toEqual([]);

  // Three Sentinels: one Sentinel-range ring on each of them.
  await page.getByRole("button", { name: /Select combat units/ }).click();
  await ui.poll(async () => (await rings(page)).length).toBe(3);
  expect((await rings(page)).map((r) => r.range)).toEqual([
    DEFINITIONS.soldier.weapon!.range,
    DEFINITIONS.soldier.weapon!.range,
    DEFINITIONS.soldier.weapon!.range,
  ]);
  expect(centers(await rings(page))).toEqual(centers(await sentinels(page)));

  // Playtest from #181: two Sentinels far apart. Each keeps its own ring and
  // nothing is drawn at the midpoint, which neither of them can reach.
  const [first, , third] = await sentinels(page);
  await page.evaluate(
    async ({ a, b }) => {
      const session = "/src/game/session.ts";
      const { view } = await import(/* @vite-ignore */ session);
      const byId = (id: number) =>
        view.state.entities.find((e: { id: number }) => e.id === id);
      byId(a).x -= 4000;
      byId(b).x += 4000;
      view.selected = [a, b];
    },
    { a: first!.id, b: third!.id },
  );
  const apart = (await sentinels(page)).filter(
    (s) => s.id === first!.id || s.id === third!.id,
  );
  await expect
    .poll(async () => centers(await rings(page)))
    .toEqual(centers(apart));
  const midpoint = (apart[0]!.x + apart[1]!.x) / 2;
  expect((await rings(page)).some((r) => Math.abs(r.x - midpoint) < 1000)).toBe(
    false,
  );
  await page.screenshot({
    path: `output/playwright/range-rings-separated-${info.project.name}.png`,
  });

  // The headquarters has no attack range: no ring.
  await page.getByRole("button", { name: /Headquarters/ }).click();
  await ui.poll(() => rings(page)).toEqual([]);
  expect(errors).toEqual([]);
});
