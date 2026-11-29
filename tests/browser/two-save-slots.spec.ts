import { expect, test } from "@playwright/test";
import { openGame } from "./keyboard-match";

test("keeps two saves and replaces only the selected slot", async ({
  page,
}, info) => {
  test.setTimeout(180_000);
  const errors = await openGame(page);
  const start = page.getByRole("button", { name: "Start skirmish" });
  const pause = page.locator("#pause");
  const save = page.getByRole("button", { name: "Save and leave" });
  const resume = page.getByRole("button", { name: /Continue saved match/ });
  const picker = page.getByRole("dialog", { name: "Choose a save slot" });
  const continuePicker = page.getByRole("dialog", {
    name: "Continue a saved match",
  });
  const slots = () =>
    page.evaluate(() => [
      localStorage.getItem("bac-saved-game"),
      localStorage.getItem("bac-saved-game-2"),
    ]);
  const startPaused = async () => {
    await start.click();
    await pause.click();
    await expect(save).toBeVisible();
  };

  await startPaused();
  await save.click();
  await expect(resume).toBeVisible();
  const [first, empty] = await slots();
  expect(first).not.toBeNull();
  expect(empty).toBeNull();

  await startPaused();
  await save.click();
  await picker.getByRole("button", { name: "Slot 2 Empty" }).click();
  await expect(resume).toBeVisible();
  const [unchangedFirst, second] = await slots();
  expect(unchangedFirst).toBe(first);
  expect(second).not.toBeNull();

  await resume.click();
  await expect(
    continuePicker.getByRole("button", { name: /^Slot 1 Skirmish/ }),
  ).toBeVisible();
  await continuePicker.screenshot({
    path: info.outputPath("continue-slots.png"),
  });
  await continuePicker
    .getByRole("button", { name: /^Slot 2 Skirmish/ })
    .click();
  await expect(save).toBeVisible();
  await save.click();
  await expect(resume).toBeVisible();
  const [preserved, updatedSecond] = await slots();
  expect(preserved).toBe(first);
  expect(updatedSecond).not.toBe(second);

  await startPaused();
  await save.click();
  await picker.getByRole("button", { name: /^Slot 1 Skirmish/ }).click();
  const replacement = page.getByRole("dialog", {
    name: "Replace saved match?",
  });
  await expect(replacement).toContainText("replace Slot 1");
  await replacement.getByRole("button", { name: "Replace and leave" }).click();
  await expect(resume).toBeVisible();
  const [updatedFirst, preservedSecond] = await slots();
  expect(updatedFirst).not.toBe(first);
  expect(preservedSecond).toBe(updatedSecond);

  await resume.click();
  await continuePicker
    .getByRole("button", { name: /^Slot 1 Skirmish/ })
    .click();
  await expect(save).toBeVisible();
  expect(errors).toEqual([]);
});
