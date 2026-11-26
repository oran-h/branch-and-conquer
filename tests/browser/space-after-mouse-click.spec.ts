import { expect, test, type Page } from "@playwright/test";
import { KEYBOARD_TEST_BUDGET, openGame, viewFlags } from "./keyboard-match";

// #483: a command-panel button clicked with the mouse kept keyboard focus, so
// the next Space activated it again (buying another unit) instead of pausing.
// #563: the same for the top-bar, Headquarters and status-bar buttons, and for
// the Field manual's opener, which got focus back when the manual closed.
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

// #563: buttons outside the command panel.

test("Space pauses after Toggle sound was clicked with the mouse, toggling the sound only once", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startWithHeadquarters(page);
  const audio = page.locator("#audio");
  const pressed = await audio.getAttribute("aria-pressed");
  const toggled = pressed === "true" ? "false" : "true";

  await audio.click();
  await expect(audio).toHaveAttribute("aria-pressed", toggled);

  await page.keyboard.press("Space");
  await expect(page.locator("#paused-banner")).toBeVisible();
  expect((await viewFlags(page)).paused).toBe(true);
  await settle(page);
  await expect(audio).toHaveAttribute("aria-pressed", toggled);
  await expect(audio).not.toBeFocused();
  expect(errors).toEqual([]);
});

test("Space pauses after the Headquarters button was clicked with the mouse", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startWithHeadquarters(page);
  const home = page.locator("#home");
  await expect(home).toBeEnabled();

  await home.click();
  await page.keyboard.press("Space");
  await expect(page.locator("#paused-banner")).toBeVisible();
  expect((await viewFlags(page)).paused).toBe(true);
  await expect(home).not.toBeFocused();
  expect(errors).toEqual([]);
});

test("Space pauses after the control-hint toggle was clicked with the mouse, toggling the hint only once", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startWithHeadquarters(page);
  const toggle = page.locator("#toggle-control-hint");
  await expect(toggle).toBeVisible();
  const expanded = await toggle.getAttribute("aria-expanded");
  const toggled = expanded === "true" ? "false" : "true";

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", toggled);

  await page.keyboard.press("Space");
  await expect(page.locator("#paused-banner")).toBeVisible();
  expect((await viewFlags(page)).paused).toBe(true);
  await settle(page);
  await expect(toggle).toHaveAttribute("aria-expanded", toggled);
  expect(errors).toEqual([]);
});

test("Space pauses after the Field manual was opened with the mouse and closed with Escape", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startWithHeadquarters(page);
  const manual = page.locator("#help-dialog");

  await page.locator("#help").click();
  await expect(manual).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(manual).toBeHidden();
  expect((await viewFlags(page)).paused).toBe(false);

  await page.keyboard.press("Space");
  await expect(page.locator("#paused-banner")).toBeVisible();
  expect((await viewFlags(page)).paused).toBe(true);
  await settle(page);
  // The manual did not open again.
  await expect(manual).toBeHidden();
  expect(errors).toEqual([]);
});

test("Tab to Toggle sound, then Space, still toggles the sound without pausing", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startWithHeadquarters(page);
  const audio = page.locator("#audio");
  // Reach the button with real Tab navigation: from the control before it.
  await audio.focus();
  await page.keyboard.press("Shift+Tab");
  await expect(audio).not.toBeFocused();
  await page.keyboard.press("Tab");
  await expect(audio).toBeFocused();
  const pressed = await audio.getAttribute("aria-pressed");

  await page.keyboard.press("Space");
  await expect(audio).toHaveAttribute(
    "aria-pressed",
    pressed === "true" ? "false" : "true",
  );
  await settle(page);
  expect((await viewFlags(page)).paused).toBe(false);
  await expect(audio).toBeFocused();
  expect(errors).toEqual([]);
});
