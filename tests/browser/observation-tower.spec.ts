import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { DEFINITIONS } from "../../packages/content/src/index";
import type { view as View } from "../../apps/web/src/game/session";
import type { siteCheck as SiteCheck } from "../../packages/simulation/src";

// The Observation Tower (#351) through the real interface at both sizes:
// built from the Buildings tab with its dotted reveal ring previewed,
// exploring its wide circle once finished, and reporting it in the panel.

const TOWER = DEFINITIONS["observation-tower"];

const snapshot = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);
const pause = (page: Page) =>
  page.getByRole("button", { name: /^Pause/ }).click();
const resume = async (page: Page) => {
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
};
const advance = (page: Page, ticks: number) =>
  page.evaluate((n) => window.__BAC__!.advance(n), ticks);

function tilePoint(page: Page, tileX: number, tileY: number) {
  return page.evaluate(
    ([tx, ty]) => {
      const game = window.__BAC__!;
      const s = game.snapshot().state;
      const a = s.entities.find((e) => e.id === 1)!;
      const b = s.entities.find((e) => e.id === 3)!;
      const pa = game.screenPoint(1)!,
        pb = game.screenPoint(3)!;
      const sx = (pb.x - pa.x) / (b.x - a.x),
        sy = (pb.y - pa.y) / (b.y - a.y);
      return {
        x: pa.x + ((tx! + 0.5) * 1000 - a.x) * sx,
        y: pa.y + ((ty! + 0.5) * 1000 - a.y) * sy,
      };
    },
    [tileX, tileY],
  );
}

test("builds an Observation Tower, previews its reveal ring and explores it once finished", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await pause(page);
  await advance(page, 300);
  await resume(page);
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());

  // A legal site a few tiles in front of the headquarters.
  const simulation =
    "/@fs/" + resolve("packages/simulation/src/index.ts").replaceAll("\\", "/");
  const site = await page.evaluate(
    async ({ path, session }) => {
      const { view }: { view: typeof View } = await import(
        /* @vite-ignore */ session
      );
      const { siteCheck }: { siteCheck: typeof SiteCheck } = await import(
        /* @vite-ignore */ path
      );
      const hq = view.state.entities.find(
        (e) => e.kind === "headquarters" && e.owner === 0,
      )!;
      const hx = Math.floor(hq.x / 1000),
        hy = Math.floor(hq.y / 1000);
      for (let d = 4; d < 8; d++)
        for (const dy of [0, -1, 1, -2, 2])
          if (siteCheck(view.state, 0, "observation-tower", hx + d, hy + dy).ok)
            return { tileX: hx + d, tileY: hy + dy };
      return null;
    },
    { path: simulation, session: "/src/game/session.ts" },
  );
  expect(site).not.toBeNull();

  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  const tab = page.locator("#production-group-toggle-buildings");
  if ((await tab.getAttribute("aria-expanded")) !== "true") await tab.click();
  const build = page.locator("#build-observation-tower");
  await expect(build).toContainText(`◆ ${TOWER.cost}`);
  await build.click();
  const at = await tilePoint(page, site!.tileX, site!.tileY);
  await page.mouse.move(at.x, at.y);
  // The dotted ring previews the whole circle it will reveal.
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.sightPreview()))
    .toEqual({ ...site, radius: TOWER.vision });
  await page.mouse.click(at.x, at.y);
  await expect
    .poll(async () =>
      (await snapshot(page)).entities.some(
        (e) => e.kind === "observation-tower" && e.owner === 0,
      ),
    )
    .toBe(true);

  // Once finished, the edge of its circle is explored.
  const edge = {
    x: site!.tileX + Math.floor(TOWER.vision / 1000) - 1,
    y: site!.tileY,
  };
  const exploredAt = async () => {
    const s = await snapshot(page);
    return s.explored[0]![edge.y * s.map.width + edge.x];
  };
  await pause(page);
  await advance(page, TOWER.buildTicks + 20);
  expect(await exploredAt()).toBe(1);
  const tower = (await snapshot(page)).entities.find(
    (e) => e.kind === "observation-tower" && e.owner === 0,
  )!;
  await resume(page);
  const point = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    tower.id,
  );
  await page.mouse.click(point.x, point.y);
  await expect(page.locator("#selection-title")).toHaveText(
    "Observation Tower",
  );
  await expect(page.locator("#selection-description")).toContainText(
    "Watching · reveals 14 tiles around it",
  );
  expect(errors).toEqual([]);
});
