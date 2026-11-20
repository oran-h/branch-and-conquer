import { expect, test, type Page } from "@playwright/test";
import {
  acceptedCommands,
  clickCounts,
  closeManual,
  countClicks,
  focusBody,
  focusedTag,
  openGame,
  pressBackToBack,
  recordKeydowns,
  startMatch,
  takeKeydowns,
  KEYBOARD_TEST_BUDGET,
  TWO_RESTART_BUDGET,
  ui,
  viewFlags,
  type BackToBackKey,
} from "./keyboard-match";

/**
 * Space is the pause shortcut on the battlefield, but a focused button or the
 * Field manual handles Space and Enter natively. Every press here is a real
 * keyboard event; the same-frame delivery cases live in keyboard-delivery.
 */

const paused = async (page: Page) => (await viewFlags(page)).paused;
const pauseButton = (page: Page) =>
  page.getByRole("button", { name: /^(Pause|Resume)/ });

/** Starts a skirmish without selecting units. */
async function startRunning(page: Page): Promise<string[]> {
  const errors = await openGame(page);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  await focusBody(page);
  return errors;
}

/** Holds a key down with four auto-repeats about 100 ms apart, then releases it. */
async function holdKey(page: Page, key: string) {
  await page.keyboard.down(key);
  for (let repeat = 0; repeat < 4; repeat++) {
    await page.waitForTimeout(100);
    await page.keyboard.down(key);
  }
  await page.keyboard.up(key);
}

test("only Space leaves keyboard capture: focused buttons get it, the page does not", async ({
  page,
}) => {
  const errors = await startRunning(page);
  await recordKeydowns(page);
  await countClicks(page, ["pause"]);
  const pause = pauseButton(page);
  await pause.focus();

  // Every other battlefield key is still captured, even on a focused button.
  const captured = [
    "KeyW",
    "KeyA",
    "KeyS",
    "KeyD",
    "ArrowUp",
    "ArrowDown",
    "ArrowLeft",
    "ArrowRight",
    "Escape",
    "KeyQ",
    "KeyH",
    "KeyF",
  ];
  for (const key of captured) await page.keyboard.press(key);
  expect((await takeKeydowns(page)).map((k) => [k.code, k.prevented])).toEqual(
    captured.map((code) => [code, true]),
  );
  await expect(pause).toBeFocused();

  // Space reaches the focused button's native activation.
  await page.keyboard.press("Space");
  expect(await takeKeydowns(page)).toEqual([
    { code: "Space", repeat: false, prevented: false },
  ]);
  expect((await clickCounts(page)).pause).toBe(1);
  expect(await paused(page)).toBe(true);

  // On the page body, the game handles Space and prevents its default.
  await focusBody(page);
  await page.keyboard.press("Space");
  expect(await takeKeydowns(page)).toEqual([
    { code: "Space", repeat: false, prevented: true },
  ]);
  expect(await paused(page)).toBe(false);
  expect((await clickCounts(page)).pause).toBe(1);
  expect(errors).toEqual([]);
});

test("Space on the page pauses once per press and never scrolls, even when held", async ({
  page,
  browser,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const fixture =
    '<body style="margin:0"><div style="height:3000px">Scroll fixture</div></body>';
  // Positive control: the same fixture without the game scrolls on Space. It
  // runs in its own browser context, so it is the active page of its window.
  // A second page in the game's context can stay a background tab whose
  // scrolling never runs, which made this check depend on page order.
  const controlContext = await browser.newContext();
  controlContext.setDefaultTimeout(60000);
  controlContext.setDefaultNavigationTimeout(60000);
  const control = await controlContext.newPage();
  await control.setContent(fixture);
  await control.keyboard.press("Space");
  await expect
    .poll(() => control.evaluate(() => window.scrollY))
    .toBeGreaterThan(0);
  await controlContext.close();

  const errors = await startRunning(page);
  await page.bringToFront();
  const scrollY = () => page.evaluate(() => window.scrollY);
  // Scrolling would start after the key event, so wait before concluding
  // that nothing scrolled.
  const expectNoScroll = async () => {
    await page.waitForTimeout(300);
    expect(await scrollY()).toBe(0);
  };

  // A deliberately scrollable page: the game layout itself does not scroll.
  await page.addStyleTag({
    content:
      "html, body { overflow: auto !important; height: auto !important; }",
  });
  await page.evaluate(() => {
    const spacer = document.createElement("div");
    spacer.style.height = "3000px";
    document.body.append(spacer);
  });
  const range = await page.evaluate(
    () =>
      document.scrollingElement!.scrollHeight -
      document.scrollingElement!.clientHeight,
  );
  expect(range).toBeGreaterThan(0);
  // Same-page positive control: keyboard scrolling works on this page.
  // PageDown is not a game key, so it scrolls natively.
  await focusBody(page);
  await page.keyboard.press("PageDown");
  await expect.poll(scrollY).toBeGreaterThan(0);
  // Chromium animates keyboard scrolling, so a positive scrollY only shows
  // that the PageDown scroll started. Wait (within the normal expect deadline)
  // until two readings 200 ms apart agree; otherwise the rest of the animation
  // moves the page again after the reset below.
  await expect
    .poll(async () => {
      const before = await scrollY();
      await page.waitForTimeout(200);
      return before > 0 && (await scrollY()) === before;
    })
    .toBe(true);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await expect.poll(scrollY).toBe(0);
  // The reset holds, so any later scroll comes from the keys under test.
  await expectNoScroll();

  await recordKeydowns(page);
  await focusBody(page);
  for (const expected of [true, false, true]) {
    await page.keyboard.press("Space");
    expect(await paused(page)).toBe(expected);
    await expectNoScroll();
  }
  expect(await takeKeydowns(page)).toEqual(
    [1, 2, 3].map(() => ({ code: "Space", repeat: false, prevented: true })),
  );

  // Held across frames: every repeat is prevented, and only the first press
  // toggles (paused → running).
  await holdKey(page, "Space");
  const held = await takeKeydowns(page);
  expect(held.map((k) => k.repeat)).toEqual([false, true, true, true, true]);
  expect(held.every((k) => k.prevented)).toBe(true);
  expect(await paused(page)).toBe(false);
  await expectNoScroll();

  // A focused button still activates once, without scrolling.
  await countClicks(page, ["pause"]);
  await pauseButton(page).focus();
  await page.keyboard.press("Space");
  expect((await clickCounts(page)).pause).toBe(1);
  expect(await paused(page)).toBe(true);
  await expectNoScroll();
  expect(errors).toEqual([]);
});

test("Space and Enter activate a focused button exactly once and do nothing on the page", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startRunning(page);
  await countClicks(page, ["pause", "select-army"]);

  // The Pause button: each Space press is one activation and one toggle.
  await pauseButton(page).focus();
  for (const expected of [true, false, true]) {
    await page.keyboard.press("Space");
    expect(await paused(page)).toBe(expected);
  }
  await page.keyboard.press("Enter");
  expect(await paused(page)).toBe(false);
  expect((await clickCounts(page)).pause).toBe(4);

  // Another button: its action runs and the game does not pause.
  await page.locator("#select-army").focus();
  await page.keyboard.press("Space");
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected.length))
    .toBe(3);
  await page.keyboard.press("Enter");
  expect((await clickCounts(page))["select-army"]).toBe(2);
  expect(await paused(page)).toBe(false);

  // Enter on the page body is not a game key.
  await focusBody(page);
  await page.keyboard.press("Enter");
  expect(await viewFlags(page)).toEqual({ paused: false, attackMode: false });
  expect(await acceptedCommands(page)).toEqual([]);
  expect((await clickCounts(page)).pause).toBe(4);
  expect(errors).toEqual([]);
});

/**
 * Adds a "More stats" disclosure, like the Almanac's (#71), either on the page
 * or inside an open modal dialog, and focuses its summary.
 */
async function focusDisclosure(page: Page, inDialog: boolean) {
  await page.evaluate((inDialog) => {
    const details = document.createElement("details");
    details.id = "fixture-details";
    details.innerHTML = "<summary>More stats</summary><p>Range 6</p>";
    if (inDialog) {
      const dialog = document.createElement("dialog");
      dialog.id = "fixture-dialog";
      dialog.append(details);
      document.body.append(dialog);
      dialog.showModal();
    } else {
      details.style.cssText =
        "position:fixed;top:8px;left:8px;z-index:1000;background:#fff";
      document.body.append(details);
    }
    document.querySelector<HTMLElement>("#fixture-details summary")!.focus();
  }, inDialog);
  await expect(page.locator("#fixture-details summary")).toBeFocused();
}

const disclosureOpen = (page: Page) =>
  page.evaluate(
    () => document.querySelector<HTMLDetailsElement>("#fixture-details")!.open,
  );

for (const inDialog of [false, true])
  test(`Space and Enter toggle a focused summary ${inDialog ? "in a dialog" : "on the page"} once per press`, async ({
    page,
  }) => {
    test.setTimeout(KEYBOARD_TEST_BUDGET);
    const errors = await startRunning(page);
    await focusDisclosure(page, inDialog);
    // Each press toggles the disclosure exactly once; a second activation
    // would undo it, and none of them is a pause shortcut.
    for (const [key, open] of [
      ["Space", true],
      ["Space", false],
      ["Enter", true],
      ["Enter", false],
    ] as const) {
      await page.keyboard.press(key);
      expect(await disclosureOpen(page), `${key} → open ${open}`).toBe(open);
      expect(await paused(page), `${key} must not pause`).toBe(false);
    }
    await expect(page.locator("#fixture-details summary")).toBeFocused();
    expect(errors).toEqual([]);
  });

test("the Field manual closes with Space or Enter and restores the earlier pause state", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startRunning(page);
  const manual = page.locator("#help-dialog");
  const close = page.getByRole("button", { name: "Close field manual" });
  for (const key of ["Space", "Enter"])
    for (const startPaused of [false, true]) {
      await focusBody(page);
      if (startPaused) {
        await page.keyboard.press("Space");
        expect(await paused(page)).toBe(true);
      }
      await page.getByRole("button", { name: "How to play" }).click();
      await expect(manual).toBeVisible();
      await expect(close).toBeFocused();
      expect(await paused(page)).toBe(true);
      await closeManual(page, () => page.keyboard.press(key));
      await expect(manual).toBeHidden();
      expect(
        await paused(page),
        `${key} from ${startPaused ? "paused" : "running"} play`,
      ).toBe(startPaused);
      if (startPaused) {
        await focusBody(page);
        await page.keyboard.press("Space");
        expect(await paused(page)).toBe(false);
      }
    }
  expect(errors).toEqual([]);
});

test("Start and Restart buttons hidden by their own activation are never activated again", async ({
  page,
}) => {
  test.setTimeout(TWO_RESTART_BUDGET);
  const errors = await openGame(page);
  await countClicks(page, ["start", "restart", "restart-match"]);
  const banner = page.locator("#paused-banner");

  // Space activates Start; Start hides, the browser moves focus to the page
  // a few milliseconds later, and later presses are game keys, not a second
  // start. Presses inside those milliseconds are tested further below.
  await page.locator("#start").focus();
  await page.keyboard.press("Space");
  await expect(page.locator("#start-screen")).toBeHidden();
  await expect.poll(() => focusedTag(page)).toBe("BODY");
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  expect(await paused(page)).toBe(true);
  expect((await clickCounts(page)).start).toBe(1);

  // Space activates the pause banner's Restart skirmish, which only arms it
  // (#191; Space again would resume). Enter confirms it, and it hides.
  await expect(banner).toBeVisible();
  await page.locator("#restart-match").focus();
  await page.keyboard.press("Space");
  await expect(page.locator("#restart-match")).toHaveText("Confirm restart");
  await page.keyboard.press("Enter");
  await expect(banner).toBeHidden();
  expect(await paused(page)).toBe(false);
  await expect.poll(() => focusedTag(page)).toBe("BODY");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  expect(await paused(page)).toBe(true);
  await page.keyboard.press("Space");
  expect(await paused(page)).toBe(false);
  expect((await clickCounts(page))["restart-match"]).toBe(2);

  // Enter activates the result screen's Restart, which then hides.
  await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ session);
    view.state.entities.find(
      (e: { owner: number; kind: string }) =>
        e.owner === 1 && e.kind === "headquarters",
    ).health = 0;
  });
  const result = page.locator("#result-screen");
  await ui(result).toBeVisible();
  await page.locator("#restart").focus();
  await page.keyboard.press("Enter");
  await expect(result).toBeHidden();
  await expect.poll(() => focusedTag(page)).toBe("BODY");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  expect(await paused(page)).toBe(true);
  expect(await clickCounts(page)).toEqual({
    start: 1,
    restart: 1,
    "restart-match": 2,
  });
  expect(errors).toEqual([]);
});

/**
 * Chromium moves focus off a control that hid itself 3–23 ms after its
 * activation, so a second key pressed straight away still targets the hidden
 * control (issue #31). It must never activate it again: a second Space counts
 * as one battlefield press (pause), a second Enter does nothing.
 */
const BACK_TO_BACK = [
  ["Enter", "Enter"],
  ["Enter", "Space"],
  ["Space", "Enter"],
  ["Space", "Space"],
] as const;
const pausedAfter = (second: BackToBackKey) => second === "Space";
/** Without this precondition a case would pass with focus already moved. */
const STALE = "the second key reached the hidden, still-focused control";

/** Ends the running match with a player victory. */
const defeatEnemy = (page: Page) =>
  page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ session);
    view.state.entities.find(
      (e: { owner: number; kind: string }) =>
        e.owner === 1 && e.kind === "headquarters",
    ).health = 0;
  });

for (const [first, second] of BACK_TO_BACK)
  test(`Start activated by ${first} ignores ${second} pressed straight after it`, async ({
    page,
  }) => {
    const errors = await openGame(page);
    await countClicks(page, ["start"]);
    await page.locator("#start").focus();
    const keys = await pressBackToBack(page, first, second);
    await expect(page.locator("#start-screen")).toBeHidden();
    expect(keys.secondTarget, STALE).toBe("BUTTON#start");
    expect((await clickCounts(page)).start).toBe(1);
    expect(await paused(page)).toBe(pausedAfter(second));
    expect(errors).toEqual([]);
  });

// Activation by Space is covered above and by the Start cases; each Restart
// case costs a full restart, so these use Enter first, then each second key.
// Restart skirmish is armed first (#191), so the Enter tested here is the
// confirming one that hides the banner.
for (const second of ["Enter", "Space"] as const) {
  test(`Restart skirmish confirmed by Enter ignores ${second} pressed straight after it`, async ({
    page,
  }) => {
    test.setTimeout(KEYBOARD_TEST_BUDGET);
    const errors = await startRunning(page);
    await page.keyboard.press("Space");
    await expect(page.locator("#paused-banner")).toBeVisible();
    await countClicks(page, ["restart-match"]);
    await page.locator("#restart-match").focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#restart-match")).toHaveText("Confirm restart");
    const keys = await pressBackToBack(page, "Enter", second);
    expect(keys.secondTarget, STALE).toBe("BUTTON#restart-match");
    expect((await clickCounts(page))["restart-match"]).toBe(2);
    expect(await paused(page)).toBe(pausedAfter(second));
    expect(errors).toEqual([]);
  });

  test(`Play again activated by Enter ignores ${second} pressed straight after it`, async ({
    page,
  }) => {
    test.setTimeout(KEYBOARD_TEST_BUDGET);
    const errors = await startRunning(page);
    await defeatEnemy(page);
    const result = page.locator("#result-screen");
    await ui(result).toBeVisible();
    await countClicks(page, ["restart"]);
    await page.locator("#restart").focus();
    const keys = await pressBackToBack(page, "Enter", second);
    await expect(result).toBeHidden();
    expect(keys.secondTarget, STALE).toBe("BUTTON#restart");
    expect((await clickCounts(page)).restart).toBe(1);
    expect(await paused(page)).toBe(pausedAfter(second));
    expect(errors).toEqual([]);
  });
}

test("controls hidden or disabled while focused submit nothing", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startRunning(page);
  await countClicks(page, ["airstrike", "attack-move"]);

  // Airstrike hides when Escape clears the headquarters selection.
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  const airstrike = page.locator("#airstrike");
  await ui(airstrike).toBeEnabled();
  const before = await page.evaluate(() => window.__BAC__!.snapshot().state);
  await airstrike.focus();
  await page.keyboard.press("Escape");
  await expect(airstrike).toBeHidden();
  await expect.poll(() => focusedTag(page)).toBe("BODY");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  expect(await paused(page)).toBe(true);
  const after = await page.evaluate(() => window.__BAC__!.snapshot().state);
  expect(after.airstrikes).toEqual([]);
  expect(after.players[0].credits - after.players[0].gathered).toBe(
    before.players[0].credits - before.players[0].gathered,
  );
  await page.keyboard.press("Space");
  expect(await paused(page)).toBe(false);

  // Attack move is disabled when Escape clears the unit selection.
  await page.locator("#select-army").click();
  const attackMove = page.locator("#attack-move");
  await ui(attackMove).toBeEnabled();
  await attackMove.focus();
  await page.keyboard.press("Escape");
  await expect(attackMove).toBeDisabled();
  await expect.poll(() => focusedTag(page)).toBe("BODY");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  expect(await viewFlags(page)).toEqual({ paused: true, attackMode: false });
  expect(await clickCounts(page)).toEqual({ airstrike: 0, "attack-move": 0 });
  expect(await acceptedCommands(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test("held Space on a focused button activates it once", async ({ page }) => {
  const errors = await startRunning(page);
  await countClicks(page, ["pause"]);
  await pauseButton(page).focus();
  await holdKey(page, "Space");
  expect((await clickCounts(page)).pause).toBe(1);
  expect(await paused(page)).toBe(true);
  await page.keyboard.press("Space");
  expect(await paused(page)).toBe(false);
  expect(errors).toEqual([]);
});

test("held E and X act once on the battlefield", async ({ page }) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startMatch(page);

  // Held E toggles attack-move once.
  await holdKey(page, "KeyE");
  expect((await viewFlags(page)).attackMode).toBe(true);
  await page.keyboard.press("KeyE");
  expect((await viewFlags(page)).attackMode).toBe(false);

  // Held X issues one stop order for the selected Sentinels.
  const before = (await acceptedCommands(page)).length;
  await holdKey(page, "KeyX");
  expect((await acceptedCommands(page)).slice(before)).toEqual(["stop"]);
  expect(errors).toEqual([]);
});
