import { expect, test, type Page } from "@playwright/test";
import { KEYBOARD_TEST_BUDGET, openGame, viewFlags } from "./keyboard-match";

// #483: a command-panel button clicked with the mouse kept keyboard focus, so
// the next Space activated it again (buying another unit) instead of pausing.
// Keyboard activation (Tab, then Space or Enter) must keep working (#74).

/** Starts a skirmish with the headquarters selected. */
async function startWithHeadquarters(page: Page): Promise<string[]> {
  const errors = await openGame(page);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  await page.keyboard.press("KeyH");
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected.length))
    .toBe(1);
  return errors;
}

/**
 * Blue's Sentinels, queued or already produced, and its credits net of
 * gathered income, which only purchases lower.
 */
function economy(page: Page) {
  return page.evaluate(() => {
    const { state } = window.__BAC__!.snapshot();
    const player = state.players[0]!;
    const hq = state.entities.find(
      (e) => e.owner === 0 && e.kind === "headquarters",
    )!;
    return {
      sentinels:
        hq.queue.filter((job) => job.kind === "soldier").length +
        state.entities.filter((e) => e.owner === 0 && e.kind === "soldier")
          .length,
      net: player.credits - player.gathered,
    };
  });
}

/** Lets a few frames and ticks pass for any order a key press might issue. */
const settle = (page: Page) => page.waitForTimeout(400);

test("Space pauses after a production button was clicked with the mouse, buying only one unit", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startWithHeadquarters(page);
  const sentinel = page.locator("#produce-soldier");
  await expect(sentinel).toBeEnabled();
  const before = await economy(page);

  await sentinel.click();
  await expect
    .poll(async () => (await economy(page)).sentinels)
    .toBe(before.sentinels + 1);
  const afterClick = await economy(page);
  const price = before.net - afterClick.net;
  expect(price).toBeGreaterThan(0);

  await page.keyboard.press("Space");
  await expect(page.locator("#paused-banner")).toBeVisible();
  expect((await viewFlags(page)).paused).toBe(true);
  await settle(page);
  // One purchase only: the queue and the credits show a single Sentinel.
  expect(await economy(page)).toEqual({
    sentinels: before.sentinels + 1,
    net: before.net - price,
  });
  expect(errors).toEqual([]);
});

test("Space pauses after a production group header was clicked with the mouse, toggling it only once", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startWithHeadquarters(page);
  const header = page.locator("#production-group-toggle-vehicles");
  await expect(header).toBeVisible();
  const expanded = await header.getAttribute("aria-expanded");

  await header.click();
  const toggled = expanded === "true" ? "false" : "true";
  await expect(header).toHaveAttribute("aria-expanded", toggled);

  await page.keyboard.press("Space");
  await expect(page.locator("#paused-banner")).toBeVisible();
  await settle(page);
  await expect(header).toHaveAttribute("aria-expanded", toggled);
  expect(errors).toEqual([]);
});

for (const key of ["Space", "Enter"] as const) {
  test(`Tab to a production button, then ${key}, still buys one unit without pausing`, async ({
    page,
  }) => {
    test.setTimeout(KEYBOARD_TEST_BUDGET);
    const errors = await startWithHeadquarters(page);
    const sentinel = page.locator("#produce-soldier");
    await expect(sentinel).toBeEnabled();
    // Reach the button with real Tab navigation: from the control before it.
    await sentinel.focus();
    await page.keyboard.press("Shift+Tab");
    await expect(sentinel).not.toBeFocused();
    await page.keyboard.press("Tab");
    await expect(sentinel).toBeFocused();
    const before = await economy(page);

    await page.keyboard.press(key);
    await expect
      .poll(async () => (await economy(page)).sentinels)
      .toBe(before.sentinels + 1);
    await settle(page);
    expect((await economy(page)).sentinels).toBe(before.sentinels + 1);
    expect((await viewFlags(page)).paused).toBe(false);
    await expect(page.locator("#paused-banner")).toBeHidden();
    // Keyboard activation keeps focus on the button, as before (#74).
    await expect(sentinel).toBeFocused();
    expect(errors).toEqual([]);
  });
}
