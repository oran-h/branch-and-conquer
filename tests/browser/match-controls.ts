import { errors, expect, type Locator, type Page } from "@playwright/test";
import { ui } from "./keyboard-match";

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

/** The current match object, kept on `window` so a restart can be detected. */
type MarkedWindow = { __restartFromPauseMatch?: unknown };

/**
 * Restarts a paused match from the pause banner and waits until the new match
 * has replaced the old one. Restart skirmish only arms on its first click;
 * Confirm restart then restarts (#191). The banner must already be showing.
 *
 * Confirm restart does not reset the match at once: it plays the white flash
 * from #717 and only restarts at the peak of the fade-in, about half a second
 * later (immediately with reduced motion). Reading the state straight after
 * the click would see the old match (#949). Like `expectRestarted` in
 * `restart-confirmation.spec.ts`, this waits for the banner to hide and polls
 * until `view.state` is a different object. A restart can block the main
 * thread for seconds, so the poll uses the longer interface deadline.
 */
export async function restartFromPause(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ session);
    (window as unknown as MarkedWindow).__restartFromPauseMatch = view.state;
  });
  await page.getByRole("button", { name: "Restart skirmish" }).click();
  await page.getByRole("button", { name: "Confirm restart" }).click();
  await ui(page.locator("#paused-banner")).toBeHidden();
  await ui
    .poll(() =>
      page.evaluate(async () => {
        const session = "/src/game/session.ts";
        const { view } = await import(/* @vite-ignore */ session);
        const marked = window as unknown as MarkedWindow;
        const restarted = view.state !== marked.__restartFromPauseMatch;
        if (restarted) delete marked.__restartFromPauseMatch;
        return restarted;
      }),
    )
    .toBe(true);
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
