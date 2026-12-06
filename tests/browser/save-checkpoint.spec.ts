import { expect, test, type Page } from "@playwright/test";
import { openGame, startMatch } from "./keyboard-match";

// #722: Save in the pause menu stores a checkpoint and keeps the player in
// the same paused match. The player saves before a battle, plays on, then
// reloads the checkpoint and finds the pre-battle state.

const SLOT_1 = "bac-saved-game";
const SLOT_2 = "bac-saved-game-2";

const slots = (page: Page) =>
  page.evaluate(
    ([a, b]) => [localStorage.getItem(a!), localStorage.getItem(b!)],
    [SLOT_1, SLOT_2],
  );

/** What a reload must bring back: tick, credits and every entity. */
const matchState = (page: Page) =>
  page.evaluate(() => {
    const { state } = window.__BAC__!.snapshot();
    return {
      tick: state.tick,
      credits: state.players.map((p) => p.credits),
      entities: state.entities.map((e) => [e.id, e.kind, e.x, e.y, e.health]),
    };
  });

/** Selection, camera (where the HQ is drawn) and pause, which Save keeps. */
const session = (page: Page) =>
  page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ path);
    return {
      paused: view.paused as boolean,
      selected: window.__BAC__!.snapshot().selected,
      camera: window.__BAC__!.screenPoint(1),
    };
  });

test("Save keeps the paused match, and reloading it restores that moment (#722)", async ({
  page,
}, info) => {
  test.setTimeout(240_000);
  const errors = await startMatch(page);
  const banner = page.locator("#paused-banner");
  const save = page.getByRole("button", { name: "Save", exact: true });
  const saveAndLeave = page.getByRole("button", { name: "Save and leave" });
  const status = page.locator("#message");

  // Slot 1 holds another save, so Save asks which slot to use.
  await page.evaluate(
    ([key]) => localStorage.setItem(key!, "{other"),
    [SLOT_1],
  );
  await page.locator("#pause").click();
  await expect(banner).toBeVisible();
  await expect(saveAndLeave).toBeVisible();
  // A skirmish offers both save buttons.
  await expect(save).toBeVisible();
  await banner.screenshot({ path: info.outputPath("pause-banner.png") });
  const before = await session(page);
  const atSave = await matchState(page);

  // Replacing Slot 1 is confirmed in Save's own words; Cancel changes nothing.
  await save.click();
  const picker = page.getByRole("dialog", { name: "Save this match" });
  await expect(picker).toContainText("You stay in this paused match.");
  await picker.getByRole("button", { name: /^Slot 1/ }).click();
  const replace = page.getByRole("dialog", { name: "Replace saved match?" });
  await expect(replace).toContainText("replace Slot 1");
  await expect(
    replace.getByRole("button", { name: "Replace and save" }),
  ).toBeVisible();
  await replace.screenshot({ path: info.outputPath("replace-and-save.png") });
  await replace.getByRole("button", { name: "Cancel" }).click();
  await expect(replace).toBeHidden();
  await expect(save).toBeFocused();
  expect(await slots(page)).toEqual(["{other", null]);
  expect(await session(page)).toEqual(before);

  // Saving to the empty Slot 2 keeps the player in the same paused match.
  await save.click();
  await picker.getByRole("button", { name: "Slot 2 Empty" }).click();
  await expect(picker).toBeHidden();
  const time = await page.evaluate(async () => {
    const summary = "/src/ui/match-summary.ts";
    const { formatMatchTime } = await import(/* @vite-ignore */ summary);
    return formatMatchTime(window.__BAC__!.snapshot().state.tick) as string;
  });
  expect(time).toMatch(/^\d\d:\d\d$/);
  await expect(status).toHaveText(`Saved to Slot 2 at ${time}.`);
  await expect(banner).toBeVisible();
  await expect(save).toBeFocused();
  expect(await session(page)).toEqual(before);
  expect(await matchState(page)).toEqual(atSave);
  const [other, checkpoint] = await slots(page);
  expect(other).toBe("{other");
  expect(checkpoint).not.toBeNull();

  // Resume and let the battle move on.
  await page.getByRole("button", { name: /Resume match/ }).click();
  await expect(banner).toBeHidden();
  await page.waitForFunction(
    (tick) => window.__BAC__!.snapshot().state.tick > tick + 60,
    atSave.tick,
  );
  await page.locator("#pause").click();
  expect((await matchState(page)).tick).toBeGreaterThan(atSave.tick);

  // Reload the checkpoint: the match is back at the moment it was saved.
  await page.getByRole("button", { name: "Main menu" }).click();
  await page
    .getByRole("dialog", { name: "Leave this match?" })
    .getByRole("button", { name: "Leave match" })
    .click();
  await page
    .getByRole("navigation", { name: "Main menu" })
    .getByRole("button", { name: /Continue saved match/ })
    .click();
  await expect(banner).toBeVisible();
  expect(await matchState(page)).toEqual(atSave);
  expect(await slots(page)).toEqual(["{other", checkpoint]);
  expect(errors).toEqual([]);
});

test("Combat laboratory does not offer Save (#722)", async ({ page }, info) => {
  const errors = await openGame(page);
  await page.locator("#menu-tools-toggle").click();
  await page.locator("#start-laboratory").click();
  await page.locator("#laboratory-fight").click();
  await expect(page.locator("#operation-mode")).toHaveText("COMBAT LABORATORY");
  await page.getByRole("button", { name: /^Pause/ }).click();
  await expect(page.locator("#paused-banner")).toBeVisible();
  // A laboratory fight is never saved, so neither save button is offered,
  // as in the tutorial (#814).
  await expect(page.locator("#pause-checkpoint")).toBeHidden();
  await expect(page.locator("#pause-save")).toBeHidden();
  await page
    .locator("#paused-banner")
    .screenshot({ path: info.outputPath("laboratory-pause-banner.png") });
  expect(errors).toEqual([]);
});
