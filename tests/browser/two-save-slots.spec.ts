import { expect, test } from "@playwright/test";
import { KEYBOARD_TEST_BUDGET, openGame } from "./keyboard-match";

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

test("refreshes the main menu and open save picker after changes in another tab", async ({
  page,
  context,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  await openGame(page);
  const writer = await context.newPage();
  await writer.goto("/");
  const resume = page.getByRole("button", { name: /Continue saved match/ });
  const manage = page.getByRole("button", { name: "Manage saves" });
  await expect(resume).toBeHidden();

  expect(
    await writer.evaluate(async () => {
      const sessionPath = "/src/game/session.ts";
      const savePath = "/src/saved-game.ts";
      const { view } = await import(/* @vite-ignore */ sessionPath);
      const { saveGame, saveSlotStore } = await import(
        /* @vite-ignore */ savePath
      );
      return saveGame(view.state, saveSlotStore(1));
    }),
  ).toBe(true);
  await page.bringToFront();
  await expect(resume).toBeVisible();

  await manage.click();
  const picker = page.getByRole("dialog", { name: "Saved matches" });
  const second = picker.getByRole("button", { name: /^Slot 2/ });
  await expect(second).toBeDisabled();

  // Use the real envelope written by saveGame to exercise another slot.
  await writer.evaluate(() => {
    const save = localStorage.getItem("bac-saved-game")!;
    localStorage.setItem("bac-saved-game-2", save);
  });
  await expect(second).toBeEnabled();
  const changedDate = await writer.evaluate(() => {
    const save = JSON.parse(localStorage.getItem("bac-saved-game-2")!);
    save.savedAt += 24 * 60 * 60 * 1000;
    localStorage.setItem("bac-saved-game-2", JSON.stringify(save));
    return new Date(save.savedAt).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
  });
  await expect(second).toContainText(changedDate);

  await second.focus();
  await writer.evaluate(() => localStorage.removeItem("bac-saved-game-2"));
  await expect(second).toBeDisabled();
  await expect(picker.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");

  await resume.focus();
  await writer.evaluate(() => localStorage.clear());
  await expect(resume).toBeHidden();
  await expect(manage).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Start skirmish" }),
  ).toBeFocused();
});
