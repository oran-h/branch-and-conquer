import { expect, test, type Page } from "@playwright/test";
import { KEYBOARD_TEST_BUDGET, startMatch, viewFlags } from "./keyboard-match";

/** Marks units destroyed; the simulation removes them on its next tick. */
async function destroy(page: Page, ids: number[]) {
  await page.evaluate(async (ids) => {
    const path = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ path);
    for (const id of ids)
      view.state.entities.find((e: { id: number }) => e.id === id).health = 0;
  }, ids);
  await page.waitForFunction(
    (ids) =>
      !window
        .__BAC__!.snapshot()
        .state.entities.some((e) => ids.includes(e.id)),
    ids,
  );
}

const selectedIds = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().selected);

const patrolPressed = (page: Page) =>
  page
    .getByRole("button", { name: "Patrol", exact: true })
    .getAttribute("aria-pressed");

test("attack move disarms when every selected unit dies (#450)", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startMatch(page);
  const ids = await selectedIds(page);

  await page.keyboard.press("KeyE");
  expect((await viewFlags(page)).attackMode).toBe(true);

  await destroy(page, ids);

  // No Esc needed: the armed mode went with the units that armed it.
  await expect.poll(async () => (await viewFlags(page)).attackMode).toBe(false);
  await expect(page.locator("#attack-move")).not.toHaveClass(/active/);
  expect(errors).toEqual([]);
});

test("attack move stays armed while a selected unit survives (#450)", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startMatch(page);
  const [survivor, ...doomed] = await selectedIds(page);

  await page.keyboard.press("KeyE");
  await destroy(page, doomed);

  expect(await selectedIds(page)).toEqual([survivor]);
  expect((await viewFlags(page)).attackMode).toBe(true);
  await expect(page.locator("#attack-move")).toHaveClass(/active/);

  // Esc still cancels, as before.
  await page.keyboard.press("Escape");
  expect((await viewFlags(page)).attackMode).toBe(false);
  expect(errors).toEqual([]);
});

test("patrol targeting disarms when every selected unit dies (#450)", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startMatch(page);
  const ids = await selectedIds(page);

  await page.getByRole("button", { name: "Patrol", exact: true }).click();
  await expect.poll(() => patrolPressed(page)).toBe("true");

  await destroy(page, ids);

  await expect.poll(() => patrolPressed(page)).toBe("false");
  expect(errors).toEqual([]);
});
