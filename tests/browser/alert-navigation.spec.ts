import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";

/**
 * U centres the camera on the latest battlefield alert (#641), B returns, and
 * the key does nothing while typing into a page control.
 */

const PLAYER_HQ = 1;
const ENEMY_HQ = 6;
/** The normal ten-second deadline for readiness waits (docs/testing.md). */
const WAIT = { timeout: 10000 };
const HINT = "Press B to return to your previous view.";
const NO_ALERTS = "No attacks or losses in the last 30 seconds.";

type View = { x: number; y: number; halfW: number; halfH: number };

/**
 * The world point at the centre of the battlefield, derived independently of
 * the camera code from where both headquarters are drawn (as in
 * event-feed.spec.ts).
 */
async function currentView(page: Page): Promise<View> {
  return page.evaluate(
    ([a, b]: [number, number]) => {
      const bac = window.__BAC__!;
      const entities = bac.snapshot().state.entities;
      const wa = entities.find((e) => e.id === a)!,
        wb = entities.find((e) => e.id === b)!;
      const sa = bac.screenPoint(a)!,
        sb = bac.screenPoint(b)!;
      const scale =
        Math.hypot(sb.x - sa.x, sb.y - sa.y) /
        Math.hypot(wb.x - wa.x, wb.y - wa.y);
      const r = document.getElementById("game")!.getBoundingClientRect();
      return {
        x: wa.x + (r.left + r.width / 2 - sa.x) / scale,
        y: wa.y + (r.top + r.height / 2 - sa.y) / scale,
        halfW: r.width / 2 / scale,
        halfH: r.height / 2 / scale,
      };
    },
    [PLAYER_HQ, ENEMY_HQ] as [number, number],
  );
}

const drawn = (page: Page) =>
  page.waitForFunction(() => window.__BAC__!.viewDrawn(), null, WAIT);
const state = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);
const advance = (page: Page, ticks: number) =>
  page.evaluate((n) => window.__BAC__!.advance(n), ticks);
const message = (page: Page) => page.locator("#message");
const gap = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y);

/** Staged: kills one of the player's units through the real per-tick pipeline. */
async function kill(page: Page, id: number): Promise<void> {
  await page.evaluate(async (id) => {
    const session = "/src/game/session.ts";
    const { view } = (await import(/* @vite-ignore */ session)) as {
      view: { state: { entities: { id: number; health: number }[] } };
    };
    view.state.entities.find((e) => e.id === id)!.health = 0;
  }, id);
  await advance(page, 1);
}

/** Moves the camera toward the enemy with the minimap, as a player would. */
async function panAway(page: Page): Promise<View> {
  const before = await currentView(page);
  const minimap = page.locator("#minimap");
  const box = (await minimap.boundingBox())!;
  await minimap.click({
    position: { x: box.width * 0.85, y: box.height * 0.4 },
  });
  await expect
    .poll(async () => gap(await currentView(page), before), WAIT)
    .toBeGreaterThan(1000);
  await drawn(page);
  return currentView(page);
}

// Both viewport projects (1366×768 and 1920×1080) run this test.
test("U centres on the latest loss, B goes back, and a focused control keeps the key", async ({
  page,
}) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.waitForFunction(
    (id) => !!window.__BAC__?.screenPoint(id),
    PLAYER_HQ,
  );
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await drawn(page);
  // Paused, game time moves only when the test advances it.
  await page.getByRole("button", { name: /^Pause/ }).click();
  await advance(page, 1);

  // No alert yet: U says so and leaves the camera where it is.
  const start = await currentView(page);
  await page.keyboard.press("u");
  await expect(message(page)).toHaveText(NO_ALERTS);
  await drawn(page);
  expect(gap(await currentView(page), start)).toBeLessThan(1);

  const victim = (await state(page)).entities.find(
    (e) => e.owner === 0 && e.kind === "soldier",
  )!;
  await kill(page, victim.id);
  const away = await panAway(page);
  expect(gap(away, victim)).toBeGreaterThan(away.halfW);

  // U jumps to where the Sentinel died and offers B.
  await page.keyboard.press("u");
  await expect(message(page)).toHaveText(
    new RegExp(`^Sentinel lost \\(\\d\\d:\\d\\d\\)\\. ${HINT}$`),
  );
  await expect
    .poll(async () => gap(await currentView(page), victim), WAIT)
    .toBeLessThan(gap(away, victim) - 1000);
  await drawn(page);
  const atAlert = await currentView(page);
  // The alert is on screen. The camera bounds can stop the centre short.
  expect(Math.abs(atAlert.x - victim.x)).toBeLessThan(atAlert.halfW);
  expect(Math.abs(atAlert.y - victim.y)).toBeLessThan(atAlert.halfH);

  // A second press stays put, still names the alert, and keeps the saved view.
  await page.keyboard.press("u");
  await expect(message(page)).toHaveText(/^Sentinel lost \(\d\d:\d\d\)\.$/);
  await page.keyboard.press("b");
  await expect(message(page)).toHaveText("Returned to your previous view.");
  await expect
    .poll(async () => gap(await currentView(page), away), WAIT)
    .toBeLessThan(1);

  // Typing into a page control is not a shortcut.
  await page.locator("#event-history summary").click();
  const filter = page.locator("#event-history-filter");
  await filter.focus();
  await page.keyboard.press("u");
  await drawn(page);
  expect(gap(await currentView(page), away)).toBeLessThan(1);
  await expect(message(page)).toHaveText("Returned to your previous view.");
  await expect(filter).toHaveValue("all");

  // Thirty seconds on, the loss is no longer an alert.
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await advance(page, 30 * 20);
  await page.keyboard.press("u");
  await expect(message(page)).toHaveText(NO_ALERTS);
  expect(errors).toEqual([]);
});

/** Staged: a player Sentinel at a world point, so a loss happens there. */
async function sentinelAt(page: Page, at: { x: number; y: number }) {
  const simulation =
    "/@fs/" + resolve("packages/simulation/src/index.ts").replaceAll("\\", "/");
  return page.evaluate(
    async ([path, at]) => {
      const session = "/src/game/session.ts";
      const { view } = await import(/* @vite-ignore */ session);
      const { spawnEntity } = await import(/* @vite-ignore */ path);
      const unit = spawnEntity(view.state, "soldier", 0, at);
      unit.order = { type: "idle" };
      return {
        id: unit.id as number,
        x: unit.x as number,
        y: unit.y as number,
      };
    },
    [simulation, at] as const,
  );
}

// Both viewport projects (1366×768 and 1920×1080) run this test.
test("U, a newer alert elsewhere, U, then B returns to the original position and zoom (#641)", async ({
  page,
}) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.waitForFunction(
    (id) => !!window.__BAC__?.screenPoint(id),
    PLAYER_HQ,
  );
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await drawn(page);
  await page.getByRole("button", { name: /^Pause/ }).click();
  await advance(page, 1);

  // Two Sentinels far apart: near the blue base and in the middle of the map.
  const { map } = await state(page);
  const hq = (await state(page)).entities.find((e) => e.id === PLAYER_HQ)!;
  const first = await sentinelAt(page, { x: hq.x + 3000, y: hq.y + 2000 });
  const second = await sentinelAt(page, {
    x: (map.width * 1000) / 2,
    y: (map.height * 1000) / 2,
  });

  // One tick so the feed has seen both units and can name their loss.
  await advance(page, 1);

  // The original view: panned toward the enemy and zoomed in once.
  await panAway(page);
  await page.locator("#zoom-in").click();
  await drawn(page);
  const original = await currentView(page);

  // U to the first loss.
  await kill(page, first.id);
  await page.keyboard.press("u");
  await expect(message(page)).toHaveText(
    new RegExp(`^Sentinel lost \\(\\d\\d:\\d\\d\\)\\. ${HINT}$`),
  );
  await expect
    .poll(async () => gap(await currentView(page), first), WAIT)
    .toBeLessThan(gap(original, first) - 1000);
  await drawn(page);
  const atFirst = await currentView(page);

  // A newer loss elsewhere; U moves on to it without the player panning.
  await kill(page, second.id);
  await page.keyboard.press("u");
  await expect
    .poll(async () => gap(await currentView(page), second), WAIT)
    .toBeLessThan(gap(atFirst, second) - 1000);
  await drawn(page);
  const atSecond = await currentView(page);
  // The two alert views really differ, so this exercises a second save.
  expect(gap(atSecond, atFirst)).toBeGreaterThan(1000);
  await expect(message(page)).toHaveText(
    new RegExp(`^Sentinel lost \\(\\d\\d:\\d\\d\\)\\. ${HINT}$`),
  );

  // B returns to the view before the first U, at its zoom, and is used up.
  await page.keyboard.press("b");
  await expect(message(page)).toHaveText("Returned to your previous view.");
  await expect
    .poll(async () => gap(await currentView(page), original), WAIT)
    .toBeLessThan(1);
  await drawn(page);
  const back = await currentView(page);
  expect(back.halfW).toBeCloseTo(original.halfW, 0);
  expect(back.halfH).toBeCloseTo(original.halfH, 0);
  await page.keyboard.press("b");
  await expect(message(page)).toContainText("No view to return to");
  expect(errors).toEqual([]);
});
