import { errors, type Locator, type Page } from "@playwright/test";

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
