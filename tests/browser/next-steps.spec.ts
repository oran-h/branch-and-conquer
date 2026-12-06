import { expect, test, type Page } from "@playwright/test";
import { startMode } from "./menu-helpers";

const panel = (page: Page) => page.locator("#next-steps");

/**
 * Waits for the first drawn frame, then steps the match by exact ticks
 * through the development hook, so the cue's one-second delay does not
 * depend on how fast this machine renders.
 */
async function playTicks(page: Page, ticks: number): Promise<void> {
  await page.waitForFunction(() => window.__BAC__?.viewDrawn(), undefined, {
    timeout: 45_000,
  });
  await page.evaluate((n) => window.__BAC__!.advance(n), ticks);
}

async function openSettings(page: Page): Promise<void> {
  await page.locator("#pause").click();
  await page.locator("#pause-settings").click();
  await expect(page.locator("#settings-dialog")).toBeVisible();
}

test("a skirmish suggests scouting, and hiding it is remembered", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(panel(page)).toBeHidden();
  await startMode(page, "skirmish");

  // Defaults leave next steps off (#939); turn them on for this cue path.
  await openSettings(page);
  await page.locator("#setting-next-steps").check();
  await page.locator("#settings-dialog button[value='done']").click();
  await page.locator("#pause-resume").click();

  // The red HQ starts in the fog, so the first open step is to scout. It
  // waits one second (20 ticks) before showing, so it never flashes. The
  // exact before/at-delay boundary is covered in tests/unit/next-steps.test.ts:
  // here the match clock runs in real time from Start, so a slow first frame
  // can already pass 20 ticks and a "still hidden" check would be flaky (#944).
  await playTicks(page, 20);
  await expect(panel(page)).toBeVisible();
  await expect(page.locator("#next-steps-label")).toHaveText(
    "Find the enemy HQ",
  );
  await expect(page.locator("#next-steps-progress")).toContainText("/4 done");
  // Screen readers hear the cue once, through a live region outside the
  // panel; the visible text itself is not live (#758 review).
  const announcer = page.locator("#next-steps-announce");
  await expect(announcer).toHaveText(/^Next step: Find the enemy HQ\./);
  await expect(page.locator("#next-steps-cue")).not.toHaveAttribute(
    "aria-live",
    /.*/,
  );
  // It must not reveal the hidden HQ.
  await expect(page.locator("#enemy-hq-value")).toHaveText("Not yet located");

  // The panel sits above the battlefield's lower controls and in the
  // overlay column, without covering the command panel.
  const box = (await panel(page).boundingBox())!;
  const sidebar = (await page.locator(".sidebar").boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(sidebar.x);

  // Harvester deliveries change the credits shown in the cue, but the same
  // step is not announced again for every delivery (#758 review).
  const label = page.locator("#next-steps-label");
  const detail = page.locator("#next-steps-detail");
  // Credits pass the threshold while "Find the enemy HQ" is showing. The box
  // must stay up through the handover instead of emptying for a second
  // (#775), so check it after every few ticks of the match.
  const seen: string[] = [];
  for (let i = 0; i < 300; i++) {
    const frame = await page.evaluate(async () => {
      window.__BAC__!.advance(5);
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      const box = document.querySelector<HTMLElement>("#next-steps")!;
      return box.hidden
        ? "hidden"
        : document.querySelector("#next-steps-label")!.textContent!;
    });
    if (seen.at(-1) !== frame) seen.push(frame);
    if (frame === "Spend your credits") break;
  }
  expect(seen).toEqual(["Find the enemy HQ", "Spend your credits"]);
  await expect(label).toHaveText("Spend your credits");
  await expect(announcer).toHaveText(/^Next step: Spend your credits\./);
  const said = (await announcer.textContent())!;
  const shown = (await detail.textContent())!;
  for (let i = 0; i < 30; i++) {
    if ((await detail.textContent()) !== shown) break;
    await playTicks(page, 40);
  }
  await expect(label).toHaveText("Spend your credits");
  await expect(detail).not.toHaveText(shown);
  await expect(announcer).toHaveText(said);

  await page.locator("#hide-next-steps").click();
  await expect(panel(page)).toBeHidden();

  await openSettings(page);
  const toggle = page.locator("#setting-next-steps");
  await expect(toggle).not.toBeChecked();

  // A fresh load keeps the choice.
  await page.reload();
  await startMode(page, "skirmish");
  await playTicks(page, 40);
  await expect(panel(page)).toBeHidden();

  await openSettings(page);
  await toggle.check();
  await page.locator("#settings-dialog button[value='done']").click();
  await page.locator("#pause-resume").click();
  await playTicks(page, 20);
  await expect(panel(page)).toBeVisible();
  expect(errors).toEqual([]);
});

test("survival has no next-step cue", async ({ page }) => {
  await page.goto("/");
  await startMode(page, "survival");
  await playTicks(page, 40);
  await expect(panel(page)).toBeHidden();
});
