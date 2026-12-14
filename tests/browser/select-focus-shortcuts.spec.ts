import { expect, test, type Page } from "@playwright/test";
import {
  acceptedCommands,
  focusBody,
  KEYBOARD_TEST_BUDGET,
  startMatch,
  viewFlags,
} from "./keyboard-match";

// #620: while the Event history filter (a <select> outside any dialog) has
// focus, letter and number keys belong to it. Before the fix, E also armed
// Attack move, H replaced the selection with the headquarters and 1 recalled
// a control group.

const selected = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().selected);

/** How many accepted player commands of this type the history holds. */
const commandCount = async (page: Page, type: string) =>
  (await acceptedCommands(page)).filter((t) => t === type).length;

/** Deploy Line's targeting phase: "idle" unless L or a right-drag armed it. */
const lineDeployPhase = (page: Page) =>
  page.evaluate(async () => {
    const module = "/src/input/line-deploy.ts";
    const { lineDeployPhase } = await import(/* @vite-ignore */ module);
    return lineDeployPhase() as string;
  });

/** Opens Event history and gives its Show dropdown keyboard focus. */
async function focusHistoryFilter(page: Page) {
  await page.locator("#event-history-toggle").click();
  const filter = page.locator("#event-history-filter");
  await expect(filter).toBeVisible();
  await filter.focus();
  await expect(filter).toBeFocused();
  return filter;
}

test("battlefield shortcuts leave a focused dropdown its keys (#620)", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startMatch(page);
  const army = await selected(page);
  // Group 2 holds the headquarters, so recalling it would change the selection.
  await page.keyboard.press("KeyH");
  await expect.poll(() => selected(page)).not.toEqual(army);
  const headquarters = await selected(page);
  await page.keyboard.press("Shift+Digit2");
  await page.getByRole("button", { name: "Select combat units" }).click();
  await expect.poll(() => selected(page)).toEqual(army);

  const filter = await focusHistoryFilter(page);

  // E: the dropdown's type-ahead picks Economy, and Attack move stays off.
  await page.keyboard.press("KeyE");
  await expect(filter).toHaveValue("economy");
  expect((await viewFlags(page)).attackMode).toBe(false);

  // H and 2 leave the selection alone, Shift+2 leaves group 2 alone, and
  // X / Shift+X issue no Stop or Hold position order.
  const stops = await commandCount(page, "stop");
  const holds = await commandCount(page, "hold-position");
  await page.keyboard.press("KeyH");
  await page.keyboard.press("Digit2");
  await page.keyboard.press("Shift+Digit2");
  await page.keyboard.press("KeyX");
  await page.keyboard.press("Shift+KeyX");
  // L leaves Deploy Line unarmed (no option starts with L, so the filter keeps its value).
  await page.keyboard.press("KeyL");
  // Give a wrongly handled press a frame to land before reading the result.
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(resolve)),
  );
  expect(await selected(page)).toEqual(army);
  expect(await commandCount(page, "stop")).toBe(stops);
  expect(await commandCount(page, "hold-position")).toBe(holds);
  expect(await lineDeployPhase(page)).toBe("idle");
  await expect(filter).toHaveValue("economy");
  await expect(filter).toBeFocused();

  // Back on the battlefield, the same keys work as before.
  await focusBody(page);
  await page.keyboard.press("KeyX");
  await expect.poll(() => commandCount(page, "stop")).toBe(stops + 1);
  await page.keyboard.press("Shift+KeyX");
  await expect.poll(() => commandCount(page, "hold-position")).toBe(holds + 1);
  await page.keyboard.press("KeyE");
  await expect.poll(async () => (await viewFlags(page)).attackMode).toBe(true);
  await page.keyboard.press("Escape");
  // L arms Deploy Line on the battlefield, and a second press cancels it.
  await page.keyboard.press("KeyL");
  await expect.poll(() => lineDeployPhase(page)).toBe("armed");
  await page.keyboard.press("KeyL");
  await expect.poll(() => lineDeployPhase(page)).toBe("idle");
  // Group 2 still holds the headquarters, not the army.
  await page.keyboard.press("Digit2");
  await expect.poll(() => selected(page)).toEqual(headquarters);
  expect(errors).toEqual([]);
});
