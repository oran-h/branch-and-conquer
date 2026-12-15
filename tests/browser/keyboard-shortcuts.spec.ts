import { expect, test, type Page } from "@playwright/test";
import {
  KEYBOARD_TEST_BUDGET,
  openGame,
  ui,
  viewFlags,
} from "./keyboard-match";

const blur = (page: Page) =>
  page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

test("E cancels airstrike targeting for free and enters attack-move", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await openGame(page);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  await page.getByRole("button", { name: "Abilities", exact: true }).click();
  const airstrike = page.getByRole("button", { name: /^Airstrike/ });
  await ui(airstrike).toBeEnabled();
  await airstrike.click();
  await expect(airstrike).toHaveAttribute("aria-pressed", "true");
  const before = await page.evaluate(() => window.__BAC__!.snapshot().state);

  await page.keyboard.press("KeyE");
  await expect(airstrike).toHaveAttribute("aria-pressed", "false");
  // An airstrike is aimed with the headquarters alone selected, so no combat
  // unit is selected yet, and Attack move does not stay armed without one
  // (#450). It is armed below once combat units are selected (#582).
  await expect.poll(async () => (await viewFlags(page)).attackMode).toBe(false);
  // Cancelling spends nothing and launches nothing, now or later.
  await page.evaluate(() => window.__BAC__!.advance(40));
  const after = await page.evaluate(() => window.__BAC__!.snapshot().state);
  expect(after.airstrikes).toEqual([]);
  expect(after.players[0].credits - after.players[0].gathered).toBe(
    before.players[0].credits - before.players[0].gathered,
  );

  // With combat units selected, E enters attack-move.
  await page.keyboard.press("KeyG");
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected.length))
    .toBe(3);
  await page.keyboard.press("KeyE");
  await expect.poll(async () => (await viewFlags(page)).attackMode).toBe(true);
  expect(errors).toEqual([]);
});

test("Space pauses and resumes a running match, but not before start or after the end", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await openGame(page);
  const banner = page.locator("#paused-banner");

  // Before the match starts, Space does nothing.
  await blur(page);
  await page.keyboard.press("Space");
  expect(await viewFlags(page)).toEqual({ paused: false, attackMode: false });
  await expect(page.locator("#start-screen")).toBeVisible();

  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  // Keyboard focus would otherwise stay on the hidden Start button.
  await blur(page);
  await page.keyboard.press("Space");
  await expect(banner).toBeVisible();
  const pausedAt = (await page.evaluate(() => window.__BAC__!.snapshot())).state
    .tick;
  await page.waitForTimeout(500);
  expect(
    (await page.evaluate(() => window.__BAC__!.snapshot())).state.tick,
  ).toBe(pausedAt);
  await page.keyboard.press("Space");
  await expect(banner).toBeHidden();
  await page.waitForFunction(
    (tick) => window.__BAC__!.snapshot().state.tick > tick,
    pausedAt,
  );

  // After the match ends, Space does nothing. The test marks the enemy
  // headquarters destroyed; the simulation removes it on its next tick.
  await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ session);
    view.state.entities.find(
      (e: { owner: number; kind: string }) =>
        e.owner === 1 && e.kind === "headquarters",
    ).health = 0;
  });
  await ui(page.locator("#result-screen")).toBeVisible();
  await blur(page);
  await page.keyboard.press("Space");
  expect((await viewFlags(page)).paused).toBe(false);
  await expect(banner).toBeHidden();
  expect(errors).toEqual([]);
});
