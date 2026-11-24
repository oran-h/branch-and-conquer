import { expect, test, type Page } from "@playwright/test";
import { DEFINITIONS } from "../../packages/content/src/index";
import {
  KEYBOARD_TEST_BUDGET,
  acceptedCommands,
  focusBody,
  openGame,
  ui,
} from "./keyboard-match";

const SENTINEL_COST = DEFINITIONS.soldier.cost;

/** Player queue length and credits spent so far (income excluded). */
const production = (page: Page) =>
  page.evaluate(() => {
    const { state } = window.__BAC__!.snapshot();
    const hq = state.entities.find(
      (e) => e.owner === 0 && e.kind === "headquarters",
    )!;
    const player = state.players[0]!;
    return {
      queue: hq.queue.map((p) => p.kind),
      // Credits minus gathered income changes only when credits are spent.
      balance: player.credits - player.gathered,
    };
  });
const selected = (page: Page) =>
  page.evaluate(() => [...window.__BAC__!.snapshot().selected].sort());

test("R queues one Sentinel only with the headquarters selected; G selects combat units like its button", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await openGame(page);
  const sentinelButton = page.locator("#produce-soldier");
  const armyButton = page.getByRole("button", { name: /Select combat units/ });
  // The hints are visible on the buttons they belong to.
  await expect(sentinelButton.locator("kbd")).toHaveText("R");
  await expect(sentinelButton.locator("kbd")).toBeVisible();
  await expect(armyButton.locator("kbd")).toHaveText("G");
  await expect(armyButton.locator("kbd")).toBeVisible();

  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  await focusBody(page);

  // Nothing selected: R does nothing.
  const start = await production(page);
  await page.keyboard.press("KeyR");
  expect(await production(page)).toEqual(start);

  // G selects exactly what the button selects.
  await armyButton.click();
  const byButton = await selected(page);
  expect(byButton.length).toBeGreaterThan(0);
  await focusBody(page);
  await page.keyboard.press("Escape");
  await expect.poll(() => selected(page)).toEqual([]);
  await page.keyboard.press("KeyG");
  await expect.poll(() => selected(page)).toEqual(byButton);

  // Combat units selected: R still does nothing.
  await page.keyboard.press("KeyR");
  expect(await production(page)).toEqual(start);

  // Headquarters selected: one press queues exactly one Sentinel and spends
  // its cost once, through the same produce command as the button.
  const hqId = await page.evaluate(
    () =>
      window
        .__BAC__!.snapshot()
        .state.entities.find((e) => e.owner === 0 && e.kind === "headquarters")!
        .id,
  );
  await page.getByRole("button", { name: /Headquarters/ }).click();
  await ui.poll(() => selected(page)).toEqual([hqId]);
  await focusBody(page);
  const before = await acceptedCommands(page);
  await page.keyboard.press("KeyR");
  await expect
    .poll(async () => (await production(page)).queue)
    .toEqual(["soldier"]);
  expect((await production(page)).balance).toBe(start.balance - SENTINEL_COST);
  expect((await acceptedCommands(page)).slice(before.length)).toEqual([
    "produce",
  ]);

  // Holding R (a press plus auto-repeats) queues one more, not several.
  await page.keyboard.down("KeyR");
  await page.keyboard.down("KeyR");
  await page.keyboard.down("KeyR");
  await page.keyboard.up("KeyR");
  // Count accepted commands rather than the queue, which may already have
  // finished the first Sentinel on a slow machine.
  await expect
    .poll(async () => (await acceptedCommands(page)).slice(before.length))
    .toEqual(["produce", "produce"]);
  // An accepted command is applied on the next simulation tick.
  await expect
    .poll(async () => (await production(page)).balance)
    .toBe(start.balance - 2 * SENTINEL_COST);

  // Ctrl+R belongs to the browser; the game does not queue a unit for it.
  // (Dispatched as a synthetic event so the page does not actually reload.)
  await page.evaluate(() =>
    window.dispatchEvent(
      new KeyboardEvent("keydown", { code: "KeyR", key: "r", ctrlKey: true }),
    ),
  );
  await page.waitForTimeout(100);
  expect((await acceptedCommands(page)).slice(before.length)).toHaveLength(2);
  expect(errors).toEqual([]);
});

test("H selects the headquarters like its button, so R then queues a Sentinel", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await openGame(page);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  await focusBody(page);
  const hqId = await page.evaluate(
    () =>
      window
        .__BAC__!.snapshot()
        .state.entities.find((e) => e.owner === 0 && e.kind === "headquarters")!
        .id,
  );

  // With combat units selected, H replaces the selection with the
  // headquarters, as the Headquarters button does (#127).
  await page.keyboard.press("KeyG");
  await expect
    .poll(async () => (await selected(page)).length)
    .toBeGreaterThan(0);
  await page.keyboard.press("KeyH");
  await ui.poll(() => selected(page)).toEqual([hqId]);

  // Its production keys work straight away.
  const start = await production(page);
  const before = await acceptedCommands(page);
  await page.keyboard.press("KeyR");
  await expect
    .poll(async () => (await production(page)).queue)
    .toEqual(["soldier"]);
  expect((await production(page)).balance).toBe(start.balance - SENTINEL_COST);
  expect((await acceptedCommands(page)).slice(before.length)).toEqual([
    "produce",
  ]);
  expect(errors).toEqual([]);
});
