import { expect, test, type Page } from "@playwright/test";
import { KEYBOARD_TEST_BUDGET, startMatch, viewFlags } from "./keyboard-match";

const dialog = (page: Page) => page.locator("#leave-match-dialog");
const pauseMenu = (page: Page) => page.locator("#pause-menu");

async function startPausedMatch(page: Page) {
  const errors = await startMatch(page);
  await page.getByRole("button", { name: /^Pause/ }).click();
  await expect(page.locator("#paused-banner")).toBeVisible();
  return errors;
}

function markMatch(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ session);
    (window as unknown as { __leaveMatchState: unknown }).__leaveMatchState =
      view.state;
    return JSON.stringify(window.__BAC__!.snapshot());
  });
}

function currentMatch(page: Page) {
  return page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ session);
    return {
      same:
        (window as unknown as { __leaveMatchState: unknown })
          .__leaveMatchState === view.state,
      contents: JSON.stringify(window.__BAC__!.snapshot()),
      paused: view.paused,
    };
  });
}

async function expectMatchPreserved(page: Page, before: string) {
  expect(await currentMatch(page)).toEqual({
    same: true,
    contents: before,
    paused: true,
  });
  expect(await viewFlags(page)).toEqual({ paused: true, attackMode: false });
}

test("Cancel and Escape close the dialog without changing the paused match", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startPausedMatch(page);
  const before = await markMatch(page);

  await pauseMenu(page).click();
  await expect(dialog(page)).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Leave this match?" }),
  ).toBeVisible();
  await expect(page.locator("#leave-match-cancel")).toBeFocused();
  await expectMatchPreserved(page, before);

  await page.locator("#leave-match-cancel").click();
  await expect(dialog(page)).toBeHidden();
  await expect(pauseMenu(page)).toBeFocused();
  await expectMatchPreserved(page, before);

  await pauseMenu(page).click();
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();
  await expect(pauseMenu(page)).toBeFocused();
  await expectMatchPreserved(page, before);
  expect(errors).toEqual([]);
});

test("keyboard confirmation returns to the main menu", async ({ page }) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startPausedMatch(page);

  await pauseMenu(page).click();
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.locator("#leave-match-confirm")).toBeFocused();
  await page.keyboard.press("Enter");

  await expect(dialog(page)).toBeHidden();
  await expect(page.locator("#start-screen")).toBeVisible();
  await expect(page.locator("#start")).toBeFocused();
  expect(
    await page.evaluate(async () => {
      const session = "/src/game/session.ts";
      const { view } = await import(/* @vite-ignore */ session);
      return view.started;
    }),
  ).toBe(false);
  expect(errors).toEqual([]);
});

test("a finished match returns from the result screen without confirmation", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startMatch(page);

  await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ session);
    const enemyHeadquarters = view.state.entities.find(
      (entity: { owner: number; kind: string }) =>
        entity.owner === 1 && entity.kind === "headquarters",
    );
    if (!enemyHeadquarters) throw new Error("Enemy headquarters not found");
    enemyHeadquarters.health = 0;
    window.__BAC__!.advance(1);
  });
  await expect(page.locator("#result-screen")).toBeVisible();
  await expect(dialog(page)).toBeHidden();

  await page.locator("#result-menu").click();
  await expect(page.locator("#start-screen")).toBeVisible();
  await expect(dialog(page)).toBeHidden();
  expect(errors).toEqual([]);
});
