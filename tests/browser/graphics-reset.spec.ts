import { expect, test, type Page } from "@playwright/test";
import { openGame, TWO_RESTART_BUDGET } from "./keyboard-match";

/** Graphics reset (#799): a lost WebGL context holds the match and tells the player. */

declare global {
  interface Window {
    __loseContext?: WEBGL_lose_context;
  }
}

const tick = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state.tick);

/** Uses the browser's own test extension to lose (and later restore) the context. */
async function loseContext(page: Page) {
  await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>("#game canvas")!;
    window.__loseContext = canvas
      .getContext("webgl")!
      .getExtension("WEBGL_lose_context")!;
    window.__loseContext.loseContext();
  });
}

async function startSkirmish(page: Page) {
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 5);
}

test("a lost context holds the match until the player resumes after the restore", async ({
  page,
}) => {
  test.setTimeout(TWO_RESTART_BUDGET);
  const errors = await openGame(page);
  await startSkirmish(page);

  await loseContext(page);
  const dialog = page.getByRole("dialog", { name: "Graphics are restarting…" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Your match is paused");
  const held = await tick(page);
  await page.waitForTimeout(500);
  expect(await tick(page)).toBe(held);

  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();

  await page.evaluate(() => window.__loseContext!.restoreContext());
  await expect(dialog).toBeHidden();
  await expect(
    page.getByText("Graphics restored. Press Space to resume."),
  ).toBeVisible();
  await page.waitForTimeout(300);
  expect(await tick(page)).toBe(held);
  await expect(page.locator("#paused-banner")).toBeVisible();

  await page.keyboard.press("Space");
  await page.waitForFunction(
    (from) => window.__BAC__!.snapshot().state.tick > from,
    held,
  );
  expect(errors).toEqual([]);
});

test("if the context never returns, Reload saves the current moment and the match recovers there", async ({
  page,
}) => {
  test.setTimeout(TWO_RESTART_BUDGET);
  const errors = await openGame(page);
  await startSkirmish(page);
  // Automatic recovery owns this match before the reset happens.
  await page.waitForFunction(async () =>
    (await navigator.locks.query()).held!.some(
      (lock) => lock.name === "bac-recovery-owner",
    ),
  );

  await loseContext(page);
  // The browser reports the loss asynchronously; read the tick once held.
  await expect(
    page.getByRole("dialog", { name: "Graphics are restarting…" }),
  ).toBeVisible();
  const held = await tick(page);
  const stalled = page.getByRole("dialog", {
    name: "The graphics did not come back",
  });
  await expect(stalled).toBeVisible({ timeout: 20_000 });
  const reload = stalled.getByRole("button", { name: "Reload the game" });
  await expect(reload).toBeFocused();
  // Still held while waiting: the checkpoint is this exact moment.
  expect(await tick(page)).toBe(held);

  await Promise.all([page.waitForEvent("load"), reload.click()]);
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  const recover = page.getByRole("button", { name: "Recover previous match" });
  await expect(recover).toBeEnabled();
  await recover.click();
  await expect(page.locator("#start-screen")).toBeHidden();
  expect(await tick(page)).toBe(held);
  expect(errors).toEqual([]);
});
