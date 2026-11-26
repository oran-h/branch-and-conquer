import { expect, test, type Page } from "@playwright/test";
import {
  clickCounts,
  closeManual,
  countClicks,
  KEYBOARD_TEST_BUDGET,
  openGame,
  startMatch,
  ui,
  viewFlags,
} from "./keyboard-match";

/**
 * Phaser queues native key events until the end of its next frame and
 * re-processes the whole queue whenever another key event arrives. Its own
 * duplicate check only compares an event with the one just before it, so a
 * press followed by other key events in the same frame can reach a handler
 * more than once (issue #31).
 *
 * Real keyboard input only lands several events in one frame by chance. These
 * tests dispatch the events synchronously in one task, so no frame can run
 * between them, and sample the affected interface state after each event.
 */
const KEYS = {
  E: { key: "e", code: "KeyE", keyCode: 69 },
  Q: { key: "q", code: "KeyQ", keyCode: 81 },
  X: { key: "x", code: "KeyX", keyCode: 88 },
  Space: { key: " ", code: "Space", keyCode: 32 },
} as const;
type KeyName = keyof typeof KEYS;
type Probe = "attackMode" | "paused" | "stopCommands";

/** Presses each key (down then up) within one frame; samples after every event. */
function pressWithinOneFrame(page: Page, keys: KeyName[], probe: Probe) {
  const events = keys.flatMap((name) =>
    (["keydown", "keyup"] as const).map((type) => ({ type, ...KEYS[name] })),
  );
  return page.evaluate(
    async ({ events, probe }) => {
      const session = "/src/game/session.ts";
      const diagnostics = "/src/diagnostics.ts";
      const { view } = await import(/* @vite-ignore */ session);
      const { diagnosticReport } = await import(/* @vite-ignore */ diagnostics);
      const sample = () =>
        probe === "stopCommands"
          ? diagnosticReport(view.state).recentCommands.filter(
              (c: { type: string }) => c.type === "stop",
            ).length
          : view[probe];
      // Events target the page body, as unfocused real key presses do.
      (document.activeElement as HTMLElement | null)?.blur();
      const samples = [];
      for (const { type, key, code, keyCode } of events) {
        const event = new KeyboardEvent(type, {
          key,
          code,
          bubbles: true,
          cancelable: true,
        });
        // Phaser routes by the legacy keyCode, which the constructor ignores.
        Object.defineProperty(event, "keyCode", { get: () => keyCode });
        Object.defineProperty(event, "which", { get: () => keyCode });
        document.body.dispatchEvent(event);
        samples.push(sample());
      }
      return samples;
    },
    { events, probe },
  );
}

test("one E press toggles attack-move once when more keys follow in the same frame", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startMatch(page);
  // E down, E up, Q down, Q up: attack-move turns on and stays on.
  expect(await pressWithinOneFrame(page, ["E", "Q"], "attackMode")).toEqual([
    true,
    true,
    true,
    true,
  ]);
  await ui(page.locator("#game")).toHaveClass(/attack-cursor/);
  // Escape still clears the mode.
  await page.keyboard.press("Escape");
  await expect(page.locator("#game")).not.toHaveClass(/attack-cursor/);
  expect(errors).toEqual([]);
});

test("one Space press toggles pause once when more keys follow in the same frame", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startMatch(page);
  // Space down, Space up, Q down, Q up: the match pauses and stays paused.
  expect(await pressWithinOneFrame(page, ["Space", "Q"], "paused")).toEqual([
    true,
    true,
    true,
    true,
  ]);
  await ui(page.locator("#paused-banner")).toBeVisible();
  expect(errors).toEqual([]);
});

test("one X press issues one stop order when more keys follow in the same frame", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startMatch(page);
  // X down, X up, Q down, Q up: exactly one stop command is accepted.
  expect(await pressWithinOneFrame(page, ["X", "Q"], "stopCommands")).toEqual([
    1, 1, 1, 1,
  ]);
  expect(errors).toEqual([]);
});

test("real keyboard E then Q enters attack-move every time and Escape clears it", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await startMatch(page);
  const game = page.locator("#game");
  // The sequence from issue #31. Timing-dependent before the fix, so this
  // complements the deterministic case above rather than replacing it.
  for (let attempt = 0; attempt < 10; attempt++) {
    await page.keyboard.press("Escape");
    await ui(game).not.toHaveClass(/attack-cursor/);
    // Escape can clear the selection, and Attack move disarms at once without
    // a combat unit selected (#450), so select the combat units again (#582).
    await page.keyboard.press("KeyG");
    await expect
      .poll(() =>
        page.evaluate(() => window.__BAC__!.snapshot().selected.length),
      )
      .toBe(3);
    await page.waitForTimeout(200);
    await page.keyboard.press("KeyE");
    await page.keyboard.press("KeyQ");
    await page.waitForTimeout(200);
    await expect(game).toHaveClass(/attack-cursor/);
  }
  expect(errors).toEqual([]);
});

/**
 * Activates a focused control with Space and then presses Q, all within one
 * frame. Synthetic events do not trigger native activation, so the control is
 * clicked between Space keyup and Q, where the browser would activate it.
 * Phaser then replays the queued Space keydown after the control has hidden
 * or closed; that replay must not count as a battlefield Space press.
 */
function activateWithinOneFrame(page: Page, selector: string) {
  return page.evaluate(
    ({ selector, keys }) => {
      const send = (
        target: EventTarget,
        type: string,
        key: (typeof keys)[number],
      ) => {
        const event = new KeyboardEvent(type, {
          key: key.key,
          code: key.code,
          bubbles: true,
          cancelable: true,
        });
        Object.defineProperty(event, "keyCode", { get: () => key.keyCode });
        Object.defineProperty(event, "which", { get: () => key.keyCode });
        target.dispatchEvent(event);
      };
      const [space, q] = keys;
      const control = document.querySelector<HTMLElement>(selector)!;
      control.focus();
      send(control, "keydown", space);
      send(control, "keyup", space);
      control.click();
      const next = document.activeElement ?? document.body;
      send(next, "keydown", q);
      send(next, "keyup", q);
    },
    { selector, keys: [KEYS.Space, KEYS.Q] as const },
  );
}

const settle = (page: Page) => page.waitForTimeout(300);

test("Space activating Start does not also pause when more keys follow in the same frame", async ({
  page,
}) => {
  const errors = await openGame(page);
  await countClicks(page, ["start"]);
  await activateWithinOneFrame(page, "#start");
  await settle(page);
  // Checked before waiting for play, so the wait cannot hide a pause toggled
  // by the replayed Space and later undone.
  expect(await viewFlags(page)).toEqual({ paused: false, attackMode: false });
  expect(await clickCounts(page)).toEqual({ start: 1 });
  // The first tick depends on frame timing (it can take longer than the
  // settle delay at 1920×1080), so wait for it within the expect deadline.
  // A paused match never reaches it.
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.snapshot().state.tick))
    .toBeGreaterThan(0);
  expect(await viewFlags(page)).toEqual({ paused: false, attackMode: false });
  expect(await clickCounts(page)).toEqual({ start: 1 });
  expect(errors).toEqual([]);
});

test("Space activating the result Restart does not also pause in the same frame", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await openGame(page);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ session);
    view.state.entities.find(
      (e: { owner: number; kind: string }) =>
        e.owner === 1 && e.kind === "headquarters",
    ).health = 0;
  });
  await ui(page.locator("#result-screen")).toBeVisible();
  await countClicks(page, ["restart"]);
  await activateWithinOneFrame(page, "#restart");
  await settle(page);
  await expect(page.locator("#result-screen")).toBeHidden();
  expect((await viewFlags(page)).paused).toBe(false);
  expect(await clickCounts(page)).toEqual({ restart: 1 });
  expect(errors).toEqual([]);
});

test("Space closing the Field manual restores the pause state when more keys follow in the same frame", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await openGame(page);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  const manual = page.locator("#help-dialog");
  for (const startPaused of [false, true]) {
    if (startPaused) await page.getByRole("button", { name: /^Pause/ }).click();
    await page.getByRole("button", { name: "How to play" }).click();
    await expect(manual).toBeVisible();
    await closeManual(page, () =>
      activateWithinOneFrame(
        page,
        '#help-dialog button[aria-label="Close field manual"]',
      ),
    );
    await settle(page);
    await expect(manual).toBeHidden();
    expect((await viewFlags(page)).paused).toBe(startPaused);
  }
  expect(errors).toEqual([]);
});
