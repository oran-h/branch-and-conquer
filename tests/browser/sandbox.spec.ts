import { expect, test } from "@playwright/test";
import { openingCredits } from "../../packages/content/src/index";
import { SANDBOX_CREDITS } from "../../packages/simulation/src/index";
import { openGame, ui } from "./keyboard-match";
import { closeAdvancedSetup, openAdvancedSetup } from "./menu-helpers";

test.describe.configure({ timeout: 240_000 });

// Sandbox (#725): start a practice match from the main menu, switch the
// opponent, turn unlimited credits off, reveal the map, and confirm nothing
// is saved or recorded.

test("Sandbox starts from the menu and its panel changes the opponent, credits and map", async ({
  page,
}, info) => {
  const errors = await openGame(page);
  // Sandbox always starts from the Standard opening, so the Skirmish opening
  // choice is hidden there and kept for a return to Skirmish.
  await openAdvancedSetup(page);
  const openings = page.locator("#skirmish-openings");
  const economy = page.locator(
    'input[name="skirmish-opening"][value="economy"]',
  );
  await ui(openings).toBeVisible();
  await page.locator(".opening-card", { has: economy }).click();
  await expect(economy).toBeChecked();
  // The fog-of-war choice is hidden the same way: a Sandbox keeps the
  // Classic shroud so Reveal map shows enemies.
  const sight = page.locator("#sight-section");
  await expect(sight).toBeVisible();
  await closeAdvancedSetup(page);
  await page.locator("#mode-sandbox").click();
  await openAdvancedSetup(page);
  await expect(openings).toBeHidden();
  await expect(sight).toBeHidden();
  await closeAdvancedSetup(page);
  await page.locator("#mode-skirmish").click();
  await openAdvancedSetup(page);
  await expect(openings).toBeVisible();
  await expect(sight).toBeVisible();
  await expect(economy).toBeChecked();
  await closeAdvancedSetup(page);
  await page.locator("#mode-sandbox").click();
  await expect(page.locator("#difficulty-group-label")).toHaveText("Opponent");
  await expect(page.locator("#sandbox-start-passive")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.locator("#sandbox-start-off").click();
  await expect(page.locator("#setup-summary")).toContainText("Opponent Off");
  await page.locator("#sandbox-start-passive").click();
  const start = page.getByRole("button", { name: "Start sandbox" });
  await ui(start).toBeEnabled();
  await start.click();

  const panel = page.locator("#sandbox-panel");
  await ui(panel).toBeVisible();
  await expect(page.locator("#operation-mode")).toHaveText("SANDBOX");
  await expect(page.locator("#credits")).toHaveText(
    SANDBOX_CREDITS.toLocaleString(),
  );
  const begun = await page.evaluate(() => window.__BAC__!.snapshot().state);
  expect(begun.mode).toBe("sandbox");
  expect(begun.sandbox!.opponent).toBe("passive");
  await page.screenshot({
    path: `output/playwright/sandbox-start-${info.project.name}.png`,
  });

  await page.locator("#sandbox-opponent-hard").click();
  await expect(page.locator("#sandbox-opponent-hard")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.locator("#sandbox-credits").click();
  await expect(page.locator("#credits")).toHaveText(
    openingCredits("standard").toLocaleString(),
  );
  await page.locator("#sandbox-reveal").click();
  await expect(page.locator("#sandbox-reveal")).toHaveText("Map revealed");
  await expect(page.locator("#sandbox-reveal")).toBeDisabled();
  const changed = await page.evaluate(() => window.__BAC__!.snapshot().state);
  expect(changed.sandbox).toEqual({
    opponent: "active",
    unlimitedCredits: false,
    mapRevealed: true,
  });
  expect(changed.difficulty).toBe("hard");
  expect(changed.explored[0].every((tile) => tile === 1)).toBe(true);
  await page.locator("#sandbox-opponent-passive").click();
  await page.screenshot({
    path: `output/playwright/sandbox-changed-${info.project.name}.png`,
  });

  // The practice match is never stored as a save, record or replay.
  // Neither save action is offered: not Save and leave, and not Save (#791).
  await page.locator("#pause").click();
  await ui(page.locator("#pause-resume")).toBeVisible();
  await expect(page.locator("#pause-save")).toBeHidden();
  await expect(page.locator("#pause-checkpoint")).toBeHidden();
  const stored = await page.evaluate(() => Object.keys(localStorage));
  expect(stored.filter((key) => /record|saved|replay/i.test(key))).toEqual([]);
  expect(errors).toEqual([]);
});
