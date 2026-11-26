import { errors, expect, type Locator, type Page } from "@playwright/test";

/**
 * Resumes a paused match with the Resume button and waits until a native
 * click can reach the battlefield. `view.paused` changes at once, but the
 * pause banner is only hidden by the next panel update; until then it covers
 * part of the canvas (at 1366×768 the middle of it) and swallows a click made
 * straight away (#564, #309, #454, #459). The wait is for the banner's real
 * hidden state and a drawn camera transform, not a fixed delay.
 */
export async function resumeMatch(page: Page): Promise<void> {
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
}

/**
 * Restarts a paused match from the pause banner. Restart skirmish only arms
 * on its first click; Confirm restart then restarts (#191). The banner must
 * already be showing.
 */
export async function restartFromPause(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Restart skirmish" }).click();
  await page.getByRole("button", { name: "Confirm restart" }).click();
}

/**
 * Autoplay controls can become unavailable between observation and a real
 * pointer click. Allow bounded functional actionability time (including
 * software-rendered frame stability), but preserve unexpected failures.
 */
export async function clickMatchControl(
  control: Pick<Locator, "isEnabled" | "click">,
  result: Pick<Locator, "isVisible">,
): Promise<boolean> {
  if ((await result.isVisible()) || !(await control.isEnabled())) return false;
  try {
    await control.click({ timeout: 10000 });
    return true;
  } catch (error) {
    if (!(error instanceof errors.TimeoutError)) throw error;
    if ((await result.isVisible()) || !(await control.isEnabled()))
      return false;
    throw error;
  }
}
