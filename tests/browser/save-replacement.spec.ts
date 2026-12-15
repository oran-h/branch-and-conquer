import { expect, test } from "@playwright/test";
import { openGame } from "./keyboard-match";

test("confirms replacing a different match and saves a continued match directly", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const errors = await openGame(page);
  const save = page.getByRole("button", { name: "Save and leave" });
  const pause = page.locator("#pause");
  const start = page.getByRole("button", { name: "Start skirmish" });
  const continueMatch = page.getByRole("button", {
    name: /Continue saved match/,
  });
  const dialog = page.getByRole("dialog", { name: "Replace saved match?" });
  const pickFirstSlot = () =>
    page
      .getByRole("dialog", { name: "Choose a save slot" })
      .getByRole("button", { name: /^Slot 1/ })
      .click();
  const slot = () =>
    page.evaluate(() => localStorage.getItem("bac-saved-game"));

  await start.click();
  await pause.click();
  await save.click();
  await expect(continueMatch).toBeVisible();
  const original = await slot();
  expect(original).not.toBeNull();

  await start.click();
  await pause.click();
  await save.click();
  await pickFirstSlot();
  await expect(dialog).toBeVisible();
  const cancel = dialog.getByRole("button", { name: "Cancel" });
  await expect(cancel).toBeFocused();
  expect(await slot()).toBe(original);
  await dialog.screenshot({ path: info.outputPath("replace-saved-match.png") });
  await cancel.click();
  await expect(dialog).toBeHidden();
  await expect(save).toBeFocused();
  await expect(page.locator("#paused-banner")).toBeVisible();
  expect(await slot()).toBe(original);

  await save.click();
  await pickFirstSlot();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.locator("#paused-banner")).toBeVisible();
  expect(await slot()).toBe(original);

  await save.click();
  await pickFirstSlot();
  await dialog.getByRole("button", { name: "Replace and leave" }).click();
  await expect(continueMatch).toBeVisible();
  expect(await slot()).not.toBe(original);

  await continueMatch.click();
  await expect(page.locator("#paused-banner")).toBeVisible();
  await save.click();
  await expect(continueMatch).toBeVisible();
  await expect(dialog).toBeHidden();
  expect(errors).toEqual([]);
});
