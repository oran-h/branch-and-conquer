import { expect, test, type Page } from "@playwright/test";
import { BUILD_COOLDOWN_TICKS, DEFINITIONS } from "../../packages/content/src";
import { openGame } from "./keyboard-match";

const walls = (page: Page) =>
  page.evaluate(() =>
    window
      .__BAC__!.snapshot()
      .state.entities.filter(
        (entity) => entity.owner === 0 && entity.kind === "wall",
      ),
  );

async function tilePoint(page: Page, tileX: number, tileY: number) {
  return page.evaluate(
    ([x, y]) => {
      const game = window.__BAC__!;
      const { entities } = game.snapshot().state;
      const home = entities.find((e) => e.id === 1)!;
      const sentinel = entities.find((e) => e.id === 3)!;
      const a = game.screenPoint(home.id)!;
      const b = game.screenPoint(sentinel.id)!;
      const scale = (b.x - a.x) / (sentinel.x - home.x);
      return {
        x: a.x + ((x! + 0.5) * 1000 - home.x) * scale,
        y: a.y + ((y! + 0.5) * 1000 - home.y) * scale,
      };
    },
    [tileX, tileY],
  );
}

test("buy adjacent Defensive Walls, reject an occupied site, and select each segment", async ({
  page,
}, info) => {
  const errors = await openGame(page);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  const build = page.getByRole("button", { name: /Build Defensive Wall/ });
  const pause = page.getByRole("button", { name: /^Pause/ });
  const resume = page.getByRole("button", { name: /^Resume/ });
  const points = [await tilePoint(page, 13, 37), await tilePoint(page, 13, 38)];
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  await page.locator("#production-group-toggle-buildings").click();

  for (const [index, point] of points.entries()) {
    await build.click();
    if (index === 1) {
      const first = points[0]!;
      await page.mouse.move(first.x, first.y);
      await expect(page.locator("#message")).toHaveText(
        "Another building is in the way.",
      );
      await page.mouse.click(first.x, first.y);
      await expect(build).toHaveAttribute("aria-pressed", "true");
      expect(await walls(page)).toHaveLength(1);
    }
    await page.mouse.move(point.x, point.y);
    await expect(page.locator("#message")).toHaveText(
      "Left click to build the Defensive Wall.",
    );
    await page.mouse.click(point.x, point.y);
    await expect.poll(async () => (await walls(page)).length).toBe(index + 1);
    await pause.click();
    await page.evaluate(
      (ticks) => window.__BAC__!.advance(ticks),
      BUILD_COOLDOWN_TICKS,
    );
    await resume.click();
    await expect(page.locator("#paused-banner")).toBeHidden();
    await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  }

  expect(
    (await walls(page)).map(({ x, y, construction }) => ({
      x,
      y,
      construction,
    })),
  ).toEqual([
    { x: 13_500, y: 37_500, construction: 0 },
    { x: 13_500, y: 38_500, construction: 0 },
  ]);
  for (const wall of await walls(page)) {
    const point = await page.evaluate(
      (id) => window.__BAC__!.screenPoint(id)!,
      wall.id,
    );
    await page.mouse.click(point.x, point.y);
    await expect(page.locator("#selection-title")).toHaveText("Defensive Wall");
    await expect(page.locator("#health-value")).toHaveText(
      `${DEFINITIONS.wall.health} / ${DEFINITIONS.wall.health}`,
    );
    await expect
      .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected))
      .toEqual([wall.id]);
  }
  await page.screenshot({ path: info.outputPath("defensive-walls.png") });
  expect(errors).toEqual([]);
});
