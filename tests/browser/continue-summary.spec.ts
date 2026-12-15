import { expect, test, type Page } from "@playwright/test";
import { TWO_RESTART_BUDGET, openGame } from "./keyboard-match";
import { startMode } from "./menu-helpers";

// #572: the main menu's Continue button names the saved match's mode and
// difficulty, not only its battlefield and time.

/** Starts a match from the menu, pauses it, and saves back to the menu. */
async function saveFromMenu(
  page: Page,
  difficulty: "normal" | "hard",
  mode: "skirmish" | "survival" | "naval",
) {
  const errors = await openGame(page);
  await page.locator(`#difficulty-${difficulty}`).click();
  await startMode(page, mode);
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  await page.getByRole("button", { name: /^Pause/ }).click();
  await expect(page.locator("#paused-banner")).toBeVisible();
  await page.getByRole("button", { name: "Save and leave" }).click();
  await expect(page.locator("#start-screen")).toBeVisible();
  return errors;
}

const continueButton = (page: Page) =>
  page
    .getByRole("navigation", { name: "Main menu" })
    .getByRole("button", { name: /Continue saved match/ });

test("Continue names a Survival match on Hard, and still resumes it (#572)", async ({
  page,
}) => {
  test.setTimeout(TWO_RESTART_BUDGET);
  const errors = await saveFromMenu(page, "hard", "survival");
  await expect(continueButton(page)).toContainText(
    "Survival · Hard · Verdant Divide ·",
  );

  // Continue still resumes the saved match in its own mode and difficulty.
  await continueButton(page).click();
  await expect(page.locator("#start-screen")).toBeHidden();
  await expect(page.locator("#operation-mode")).toHaveText("SURVIVAL");
  expect(
    await page.evaluate(() => window.__BAC__!.snapshot().state.difficulty),
  ).toBe("hard");
  expect(errors).toEqual([]);
});

test("Continue names a Skirmish match on Normal (#572)", async ({ page }) => {
  test.setTimeout(TWO_RESTART_BUDGET);
  const errors = await saveFromMenu(page, "normal", "skirmish");
  await expect(continueButton(page)).toContainText(
    "Skirmish · Normal · Verdant Divide ·",
  );
  expect(errors).toEqual([]);
});

test("Continue names a Naval Warfare match (#572)", async ({ page }) => {
  test.setTimeout(TWO_RESTART_BUDGET);
  const errors = await saveFromMenu(page, "hard", "naval");
  await expect(continueButton(page)).toContainText(
    "Naval Warfare · Hard · Tidal Reach ·",
  );
  expect(errors).toEqual([]);
});
