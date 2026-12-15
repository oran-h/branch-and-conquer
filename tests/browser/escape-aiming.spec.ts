import { expect, test, type Page } from "@playwright/test";
import { KEYBOARD_TEST_BUDGET, startMatch, viewFlags } from "./keyboard-match";

// #559: Escape leaves Attack move and Patrol aiming like every other aiming
// mode: the selection stays and the status bar says the mode was cancelled.
// With nothing armed, Escape still clears the selection.

const selected = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().selected);
const message = (page: Page) => page.locator("#message");

test("Escape leaves Attack move aiming, keeps the selection and says so (#559)", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startMatch(page);
  const group = await selected(page);
  expect(group).toHaveLength(3);
  // A message that Escape must not bring back.
  await page.keyboard.press("KeyH");
  await page.keyboard.press("KeyR");
  await expect(message(page)).toHaveText("Order acknowledged.");
  await page.getByRole("button", { name: "Select combat units" }).click();
  await expect.poll(() => selected(page)).toEqual(group);

  await page.keyboard.press("KeyE");
  await expect(message(page)).toHaveText(
    "Attack move: click a destination on the battlefield.",
  );
  expect((await viewFlags(page)).attackMode).toBe(true);

  await page.keyboard.press("Escape");
  await expect(message(page)).toHaveText("Attack move cancelled.");
  expect((await viewFlags(page)).attackMode).toBe(false);
  expect(await selected(page)).toEqual(group);

  // A second Escape, with nothing armed, still clears the selection.
  await page.keyboard.press("Escape");
  await expect.poll(() => selected(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test("Escape leaves Patrol aiming, keeps the selection and says so (#559)", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startMatch(page);
  const group = await selected(page);
  expect(group).toHaveLength(3);
  await page.keyboard.press("KeyH");
  await page.keyboard.press("KeyR");
  await expect(message(page)).toHaveText("Order acknowledged.");
  await page.getByRole("button", { name: "Select combat units" }).click();
  await expect.poll(() => selected(page)).toEqual(group);

  const patrol = page.getByRole("button", { name: "Patrol", exact: true });
  await patrol.click();
  await expect(patrol).toHaveAttribute("aria-pressed", "true");
  await expect(message(page)).toHaveText(
    "Click the far end of the patrol route. Esc cancels.",
  );

  await page.keyboard.press("Escape");
  await expect(message(page)).toHaveText("Patrol cancelled.");
  await expect(patrol).toHaveAttribute("aria-pressed", "false");
  expect(await selected(page)).toEqual(group);

  await page.keyboard.press("Escape");
  await expect.poll(() => selected(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test("Escape with nothing armed still clears the selection (#559)", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startMatch(page);
  expect(await selected(page)).toHaveLength(3);
  expect((await viewFlags(page)).attackMode).toBe(false);
  await page.keyboard.press("Escape");
  await expect.poll(() => selected(page)).toEqual([]);
  expect(errors).toEqual([]);
});
