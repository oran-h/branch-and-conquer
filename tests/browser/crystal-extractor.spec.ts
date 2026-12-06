import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { DEFINITIONS } from "../../packages/content/src/index";
import type { view as View } from "../../apps/web/src/game/session";
import type { siteCheck as SiteCheck } from "../../packages/simulation/src";

// The Crystal Extractor (#350) through the real interface at both sizes:
// built from the Buildings tab, its preview ringing the field it will
// claim, the panel reporting the crystals left, and a sale freeing it.

const EXTRACTOR = DEFINITIONS["crystal-extractor"];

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

/** The screen position of a tile's centre, from two entities' screen points. */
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

test("builds a Crystal Extractor beside a field, shows what it mines and sells it", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await pause(page);
  // Bank its price before the run starts.
  await advance(page, 900);
  await resume(page);
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());

  // The legal site nearest the field closest to the headquarters.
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
      const s = view.state;
      const hq = s.entities.find(
        (e) => e.kind === "headquarters" && e.owner === 0,
      )!;
      const fields = s.map.deposits
        .filter((d) => !d.salvage && d.amount > 0)
        .sort(
          (a, b) =>
            Math.hypot(a.x - hq.x, a.y - hq.y) -
            Math.hypot(b.x - hq.x, b.y - hq.y),
        );
      for (const field of fields) {
        const fx = Math.floor(field.x / 1000),
          fy = Math.floor(field.y / 1000);
        for (let dy = -2; dy <= 2; dy++)
          for (let dx = -2; dx <= 2; dx++)
            if (siteCheck(s, 0, "crystal-extractor", fx + dx, fy + dy).ok)
              return { tileX: fx + dx, tileY: fy + dy };
      }
      return null;
    },
    { path: simulation, session: "/src/game/session.ts" },
  );
  expect(site).not.toBeNull();

  // Build it natively from the Buildings tab.
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  const tab = page.locator("#production-group-toggle-buildings");
  if ((await tab.getAttribute("aria-expanded")) !== "true") await tab.click();
  const build = page.locator("#build-crystal-extractor");
  await expect(build).toContainText(`◆ ${EXTRACTOR.cost}`);
  await build.click();
  const at = await tilePoint(page, site!.tileX, site!.tileY);
  await page.mouse.move(at.x, at.y);
  // The preview rings the field it would claim.
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.extractorClaim()))
    .toBeGreaterThan(0);
  const ringed = await page.evaluate(() => window.__BAC__!.extractorClaim());
  await page.mouse.click(at.x, at.y);
  await expect
    .poll(async () => {
      const s = await snapshot(page);
      return s.entities.find(
        (e) => e.kind === "crystal-extractor" && e.owner === 0,
      )?.extractsDepositId;
    })
    .toBe(ringed);

  // Finished, it reports what it mines.
  await pause(page);
  await advance(page, EXTRACTOR.buildTicks + 70);
  const s = await snapshot(page);
  const extractor = s.entities.find(
    (e) => e.kind === "crystal-extractor" && e.owner === 0,
  )!;
  await resume(page);
  const point = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    extractor.id,
  );
  await page.mouse.click(point.x, point.y);
  await expect(page.locator("#selection-title")).toHaveText(
    "Crystal Extractor",
  );
  await expect(page.locator("#selection-description")).toContainText(
    /Extracting · [\d,]+ crystals left/,
  );

  // Selling it removes it and frees the field.
  await page.locator("#sell").click();
  await expect
    .poll(async () =>
      (await snapshot(page)).entities.some((e) => e.id === extractor.id),
    )
    .toBe(false);
  expect(errors).toEqual([]);
});
