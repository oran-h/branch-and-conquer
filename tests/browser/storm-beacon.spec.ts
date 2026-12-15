import { expect, test, type Page } from "@playwright/test";
import { openMoreOrders } from "./menu-helpers";
import { siteCheck } from "../../packages/simulation/src/index";
import type { GameState } from "../../packages/shared/src/index";

/**
 * The legal Storm Beacon site nearest Blue's headquarters on the live map,
 * found with the same rule the Build button uses, so the scenario does not
 * depend on one map's layout.
 */
function beaconSite(state: GameState): { tileX: number; tileY: number } {
  const hq = state.entities.find((e) => e.id === 1)!;
  const hx = Math.floor(hq.x / 1000),
    hy = Math.floor(hq.y / 1000);
  for (let r = 1; r < 12; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (siteCheck(state, 0, "storm-beacon", hx + dx, hy + dy).ok)
          return { tileX: hx + dx, tileY: hy + dy };
      }
  throw new Error("No Storm Beacon site near the headquarters");
}

/** Screen position of a tile centre, derived from two known entity positions. */
async function tilePoint(page: Page, tileX: number, tileY: number) {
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

/** Runs `change` against the live session (development builds only). */
async function stage(page: Page, change: string) {
  await page.evaluate(async (change) => {
    const path = "/src/game/session.ts";
    const session = await import(/* @vite-ignore */ path);
    new Function("session", change)(session);
  }, change);
}

const state = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);

test("builds a Storm Beacon, shows both players its clock and calls a storm", async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  await stage(page, "session.view.state.players[0].credits = 5000;");

  // Build through the headquarters' Build button.
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  // Buildings are listed in the production panel's Buildings tab.
  await page.locator("#production-group-toggle-buildings").click();
  await page.getByRole("button", { name: /Build Storm Beacon/ }).click();
  const { tileX, tileY } = beaconSite(await state(page));
  const site = await tilePoint(page, tileX, tileY);
  await page.mouse.click(site.x, site.y);
  await expect
    .poll(async () =>
      (await state(page)).entities.some((e) => e.kind === "storm-beacon"),
    )
    .toBe(true);
  const status = page.locator("#storm-status");
  await expect(status).toBeVisible();
  await expect(status).toContainText("Your storm · Building");

  // Skip construction and the charge: both are covered tick by tick headlessly.
  await page.getByRole("button", { name: /^Pause/ }).click();
  await stage(
    page,
    `for (const e of session.view.state.entities)
       if (e.kind === "storm-beacon") { e.construction = 0; e.charge = 0; }`,
  );
  await page.evaluate(() => window.__BAC__!.advance(1));
  await expect(status).toContainText("Your storm · Storm ready");

  // Both public clocks at once: the enemy's beacon is charging too. Staged as
  // a copy of ours at the mirrored site; only the header is measured here.
  await stage(
    page,
    `const s = session.view.state;
     const own = s.entities.find((e) => e.kind === "storm-beacon");
     s.entities.push({
       ...structuredClone(own),
       id: s.nextId++,
       owner: 1,
       x: s.map.width * 1000 - own.x,
       y: s.map.height * 1000 - own.y,
       charge: 2400,
     });`,
  );
  await page.evaluate(() => window.__BAC__!.advance(1));
  await expect(status).toContainText("Enemy storm · Charging");
  await expect(page.locator("#storm-status .storm-chip")).toHaveCount(2);
  // The header still fits the supported viewport: no horizontal page
  // scroll, the brand and Pause stay on screen, and focusing a control
  // does not scroll the page sideways.
  await page.locator("#pause").focus();
  const fit = await page.evaluate(() => {
    const box = (selector: string) =>
      document.querySelector(selector)!.getBoundingClientRect();
    return {
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      scrollX: window.scrollX,
      brandLeft: box("header").left,
      pauseRight: box("#pause").right,
      width: window.innerWidth,
    };
  });
  expect(fit.overflow).toBeLessThanOrEqual(0);
  expect(fit.scrollX).toBe(0);
  expect(fit.brandLeft).toBeGreaterThanOrEqual(0);
  expect(fit.pauseRight).toBeLessThanOrEqual(fit.width);
  await page.screenshot({ path: info.outputPath("two-clocks.png") });
  await page.getByRole("button", { name: /^Resume/ }).click();

  // Select the beacon, aim, cancel with Escape, then call it on a Sentinel.
  const beaconId = (await state(page)).entities.find(
    (e) => e.kind === "storm-beacon",
  )!.id;
  const beacon = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    beaconId,
  );
  await page.mouse.click(beacon.x, beacon.y);
  await openMoreOrders(page);
  const callStorm = page.getByRole("button", { name: /Call storm/ });
  await expect(callStorm).toBeEnabled();
  await callStorm.click();
  await expect(callStorm).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(callStorm).toHaveAttribute("aria-pressed", "false");
  await callStorm.click();
  const target = await page.evaluate(() => window.__BAC__!.screenPoint(3)!);
  await page.mouse.click(target.x, target.y);
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.evaluate(() => window.__BAC__!.advance(1));
  const called = await state(page);
  expect(called.storms).toHaveLength(1);
  await expect(status).toContainText("Your storm · Charging 3:00");
  await expect(callStorm).toBeDisabled();
  await page.evaluate(() => window.__BAC__!.advance(20));
  await page.screenshot({ path: info.outputPath("storm-warning.png") });

  // The marked Sentinel stands still and is struck when the warning ends.
  await page.evaluate(() => window.__BAC__!.advance(60));
  const struck = await state(page);
  expect(struck.storms).toEqual([]);
  expect(struck.entities.some((e) => e.id === 3)).toBe(false);
  expect(errors).toEqual([]);
});
