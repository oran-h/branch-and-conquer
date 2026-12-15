import { expect, test, type Locator, type Page } from "@playwright/test";
import { openGame } from "./keyboard-match";

// #721: a player deletes one saved-match slot from the main menu with the
// keyboard alone. Cancel is the safe default, the confirmation names the
// slot, and nothing else in browser storage changes.

const SLOT_1 = "bac-saved-game";
const SLOT_2 = "bac-saved-game-2";

/** Every stored key except the two save slots: settings, records, hints. */
const otherStorage = (page: Page) =>
  page.evaluate(
    ([a, b]) =>
      Object.fromEntries(
        Object.entries({ ...localStorage }).filter(
          ([key]) => key !== a && key !== b,
        ),
      ),
    [SLOT_1, SLOT_2],
  );
const slots = (page: Page) =>
  page.evaluate(
    ([a, b]) => [localStorage.getItem(a!), localStorage.getItem(b!)],
    [SLOT_1, SLOT_2],
  );

/** Moves focus with Tab only, as a keyboard player would. */
async function tabTo(page: Page, target: Locator) {
  for (let i = 0; i < 12; i++) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  await expect(target).toBeFocused();
}

test("deletes one save slot with the keyboard, after a cancel (#721)", async ({
  page,
}, info) => {
  test.setTimeout(180_000);
  const errors = await openGame(page);
  const menu = page.getByRole("navigation", { name: "Main menu" });
  const resume = menu.getByRole("button", { name: /Continue saved match/ });
  const manage = menu.getByRole("button", { name: "Manage saves" });

  // Slot 1: a real saved match. Slot 2: data the game cannot read.
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.locator("#pause").click();
  await page.getByRole("button", { name: "Save and leave" }).click();
  await expect(resume).toBeVisible();
  await page.evaluate(([key]) => localStorage.setItem(key!, "{nope"), [SLOT_2]);
  const [first] = await slots(page);
  const others = await otherStorage(page);

  await page.screenshot({ path: info.outputPath("menu-manage-saves.png") });
  await manage.focus();
  await page.keyboard.press("Enter");
  const picker = page.getByRole("dialog", { name: "Saved matches" });
  await expect(picker).toBeVisible();
  await expect(
    picker.getByRole("button", { name: "Slot 2 Unreadable save" }),
  ).toBeVisible();
  const deleteSlot2 = picker.getByRole("button", { name: "Delete Slot 2" });
  await picker.screenshot({ path: info.outputPath("saved-matches.png") });
  await tabTo(page, deleteSlot2);

  // Cancel keeps the slot and returns focus to the Delete button.
  await page.keyboard.press("Enter");
  const confirm = page.getByRole("dialog", { name: "Delete saved match?" });
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText("Delete Slot 2?");
  await expect(confirm).toContainText("can't be read");
  const cancel = confirm.getByRole("button", { name: "Cancel" });
  await expect(cancel).toBeFocused();
  await confirm.screenshot({ path: info.outputPath("delete-unreadable.png") });
  await page.keyboard.press("Enter");
  await expect(confirm).toBeHidden();
  await expect(deleteSlot2).toBeFocused();
  expect(await slots(page)).toEqual([first, "{nope"]);

  // A storage failure deletes nothing and says so.
  await page.keyboard.press("Enter");
  await expect(cancel).toBeFocused();
  await page.evaluate(() => {
    const original = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function () {
      Storage.prototype.removeItem = original;
      throw new DOMException("blocked", "SecurityError");
    };
  });
  await page.keyboard.press("Tab");
  await expect(
    confirm.getByRole("button", { name: "Delete Slot 2" }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(confirm).toBeHidden();
  await expect(picker.locator("#save-slots-note")).toHaveText(
    "Could not delete Slot 2: browser storage is unavailable. Your saves are unchanged.",
  );
  await expect(deleteSlot2).toBeFocused();
  expect(await slots(page)).toEqual([first, "{nope"]);

  // Confirming deletes Slot 2 only.
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(confirm).toBeHidden();
  await expect(picker.locator("#save-slots-note")).toHaveText(
    "Slot 2 deleted.",
  );
  await expect(
    picker.getByRole("button", { name: "Slot 2 Empty" }),
  ).toBeVisible();
  await expect(deleteSlot2).toBeHidden();
  // The Delete button is gone with its save, so focus lands on Cancel.
  await expect(picker.getByRole("button", { name: "Cancel" })).toBeFocused();
  expect(await slots(page)).toEqual([first, null]);
  expect(await otherStorage(page)).toEqual(others);
  await expect(resume).toContainText("Skirmish ·");

  // The readable slot is named with its summary. If it changes while the
  // confirmation is open, the player is asked again about the new contents.
  const deleteSlot1 = picker.getByRole("button", { name: "Delete Slot 1" });
  await tabTo(page, deleteSlot1);
  await page.keyboard.press("Enter");
  await expect(confirm).toContainText(/Delete Slot 1 — Skirmish · Normal · /);
  await confirm.screenshot({ path: info.outputPath("delete-slot-1.png") });
  await page.evaluate(
    ([key]) => localStorage.setItem(key!, "{edited"),
    [SLOT_1],
  );
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText("Slot 1 changed.");
  await expect(confirm).toContainText("can't be read");
  await expect(cancel).toBeFocused();
  expect(await slots(page)).toEqual(["{edited", null]);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(confirm).toBeHidden();
  expect(await slots(page)).toEqual([null, null]);
  expect(await otherStorage(page)).toEqual(others);

  // With no saves left, the menu drops Continue and Manage saves.
  await page.keyboard.press("Escape");
  await expect(picker).toBeHidden();
  await expect(resume).toBeHidden();
  await expect(manage).toBeHidden();
  await expect(page.locator("#start")).toBeFocused();
  expect(errors).toEqual([]);
});
