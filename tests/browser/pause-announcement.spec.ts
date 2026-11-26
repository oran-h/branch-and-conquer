import { expect, test, type Page } from "@playwright/test";
import { KEYBOARD_TEST_BUDGET, focusBody, openGame } from "./keyboard-match";

// Screen-reader feedback for pause and resume (#566): the status bar
// (`#message`, `role="status"`) says so once per change, whatever paused the
// match, and is never rewritten with the same text.

const PAUSED = "Match paused. Press Space to resume.";
const RESUMED = "Match resumed.";

declare global {
  interface Window {
    __statusWrites?: string[];
  }
}

/** Records the status bar's text after every DOM write to it. */
async function recordStatus(page: Page) {
  await page.evaluate(() => {
    const status = document.getElementById("message")!;
    window.__statusWrites = [];
    new MutationObserver(() =>
      window.__statusWrites!.push(status.textContent ?? ""),
    ).observe(status, { childList: true, characterData: true, subtree: true });
  });
}

const writes = (page: Page) => page.evaluate(() => [...window.__statusWrites!]);

/** Waits two painted frames, so the status bar reflects the latest state. */
const frames = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done())),
      ),
  );

/** Expects the status writes since `from` to be exactly `said`. */
async function expectSaid(page: Page, from: number, said: string[]) {
  await expect.poll(async () => (await writes(page)).slice(from)).toEqual(said);
  // Several more frames do not repeat it.
  await page.waitForTimeout(400);
  expect((await writes(page)).slice(from)).toEqual(said);
}

test("pausing and resuming is announced once each in the status bar, by Space, the Pause button and a pausing dialog", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await openGame(page);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  await recordStatus(page);
  await focusBody(page);
  await frames(page);

  // A running match does not rewrite the status with the same words.
  await page.waitForTimeout(400);
  const quiet = await writes(page);
  for (let i = 1; i < quiet.length; i++)
    expect(quiet[i]).not.toBe(quiet[i - 1]);

  // Space: one announcement each way; focus stays where it was.
  let from = (await writes(page)).length;
  await page.keyboard.press("Space");
  await expect(page.locator("#paused-banner")).toBeVisible();
  await expectSaid(page, from, [PAUSED]);
  await expect(page.locator("#message")).toHaveText(PAUSED);
  expect(
    await page.evaluate(() => document.activeElement === document.body),
  ).toBe(true);
  from = (await writes(page)).length;
  await page.keyboard.press("Space");
  await expect(page.locator("#paused-banner")).toBeHidden();
  await expectSaid(page, from, [RESUMED]);

  // The Pause button says the same.
  from = (await writes(page)).length;
  await page.locator("#pause").click();
  await expect(page.locator("#paused-banner")).toBeVisible();
  await expectSaid(page, from, [PAUSED]);
  from = (await writes(page)).length;
  await page.locator("#pause").click();
  await expect(page.locator("#paused-banner")).toBeHidden();
  await expectSaid(page, from, [RESUMED]);

  // A dialog that pauses the match (the Field manual), then closing it.
  from = (await writes(page)).length;
  await page.locator("#help").click();
  await expect(page.locator("#help-dialog")).toBeVisible();
  await expectSaid(page, from, [PAUSED]);
  from = (await writes(page)).length;
  await page.keyboard.press("Escape");
  await expect(page.locator("#help-dialog")).toBeHidden();
  await expect(page.locator("#paused-banner")).toBeHidden();
  await expectSaid(page, from, [RESUMED]);

  // Space still pauses and resumes after all of that.
  await focusBody(page);
  await page.keyboard.press("Space");
  await expect(page.locator("#paused-banner")).toBeVisible();
  await page.keyboard.press("Space");
  await expect(page.locator("#paused-banner")).toBeHidden();

  expect(errors).toEqual([]);
});

test("pausing from a dialog that was opened while paused says nothing more on closing it", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await openGame(page);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  await recordStatus(page);
  await focusBody(page);

  await page.keyboard.press("Space");
  await expect(page.locator("#paused-banner")).toBeVisible();
  // Settings from the pause panel: still paused while open and after closing.
  const from = (await writes(page)).length;
  await page.locator("#pause-settings").click();
  await expect(page.locator("#settings-dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#settings-dialog")).toBeHidden();
  await expect(page.locator("#paused-banner")).toBeVisible();
  await expectSaid(page, from, []);
  await expect(page.locator("#message")).toHaveText(PAUSED);

  expect(errors).toEqual([]);
});

test("a message written on the same frame as the pause is kept, not replaced by the announcement", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await openGame(page);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  await focusBody(page);
  // Select the headquarters, so F (build) answers while paused.
  await page.keyboard.press("KeyH");
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected))
    .toEqual([1]);

  // Space and F before the next frame: the specific reply stays.
  await page.keyboard.press("Space");
  await page.keyboard.press("KeyF");
  await expect(page.locator("#paused-banner")).toBeVisible();
  await expect(page.locator("#message")).toHaveText(
    "Resume the match to build.",
  );
  await frames(page);
  await page.waitForTimeout(400);
  await expect(page.locator("#message")).toHaveText(
    "Resume the match to build.",
  );
  // Resuming is still announced.
  await page.keyboard.press("Space");
  await expect(page.locator("#paused-banner")).toBeHidden();
  await expect(page.locator("#message")).toHaveText(RESUMED);

  expect(errors).toEqual([]);
});
