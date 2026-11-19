import { expect, type CDPSession, type Page } from "@playwright/test";

/**
 * Timing budgets, from a traced run of every keyboard test at both viewport
 * sizes (one worker, two-CPU container, SwiftShader WebGL, 2026-11-13) and an
 * untraced full run the same day. The slow steps are:
 * - loading the page and starting a match: up to 13.3 s at 1920×1080;
 * - the first selection of a match, whose portrait readback blocks the main
 *   thread for 2.6 s at 1366×768 and 7.2 s at 1920×1080 (issue #68);
 * - a restart, which blocks it for 6.7–11.9 s at 1920×1080;
 * - the result screen after a forced win: up to 4.6 s at 1920×1080.
 *
 * `ui` is only for an interface assertion straight after a first selection
 * (measured waits up to 9.7 s) or for the result screen; other assertions
 * now use the doubled 10 s default.
 */
export const ui = expect.configure({ timeout: 30000 });

/**
 * For keyboard tests whose longest run exceeded 20 s, all at 1920×1080
 * (longest 31.6 s). The same test varied by up to 20 % between runs, so this
 * originally allowed about twice the longest. The instructor has since doubled
 * every deadline: this budget is now 120 s and the ordinary default is 60 s.
 */
export const KEYBOARD_TEST_BUDGET = 120_000;

/** For the one test with two restarts (longest run 36.8 s). */
export const TWO_RESTART_BUDGET = 160_000;

/** Opens the page and collects uncaught page errors. */
export async function openGame(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  return errors;
}

/** Starts a skirmish with the three starting Sentinels selected. */
export async function startMatch(page: Page): Promise<string[]> {
  const errors = await openGame(page);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  await page.getByRole("button", { name: "Select combat units" }).click();
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected.length))
    .toBe(3);
  return errors;
}

/** Reads browser interface state that the snapshot hook does not expose. */
export function viewFlags(page: Page) {
  return page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ session);
    return {
      paused: view.paused as boolean,
      attackMode: view.attackMode as boolean,
    };
  });
}

/** Counts clicks on the given element IDs from now on, native or scripted. */
export function countClicks(page: Page, ids: string[]) {
  return page.evaluate((ids) => {
    const counts: Record<string, number> = {};
    (window as unknown as { __clicks: typeof counts }).__clicks = counts;
    for (const id of ids) {
      counts[id] = 0;
      document
        .getElementById(id)!
        .addEventListener("click", () => counts[id]!++);
    }
  }, ids);
}

export function clickCounts(page: Page) {
  return page.evaluate(
    () => (window as unknown as { __clicks: Record<string, number> }).__clicks,
  );
}

export interface KeydownRecord {
  code: string;
  repeat: boolean;
  prevented: boolean;
}

/**
 * Records every keydown that reaches the window, after the game has handled
 * it, so a test can see whether its default action was prevented.
 */
export function recordKeydowns(page: Page) {
  return page.evaluate(() => {
    const log: KeydownRecord[] = [];
    (window as unknown as { __keydowns: KeydownRecord[] }).__keydowns = log;
    window.addEventListener("keydown", (event) =>
      log.push({
        code: event.code,
        repeat: event.repeat,
        prevented: event.defaultPrevented,
      }),
    );
  });
}

/** Returns and clears the keydowns recorded since the last call. */
export function takeKeydowns(page: Page): Promise<KeydownRecord[]> {
  return page.evaluate(() => {
    const log = (window as unknown as { __keydowns: KeydownRecord[] })
      .__keydowns;
    return log.splice(0, log.length);
  });
}

/**
 * Types of the commands the human player issued, oldest first. The diagnostic
 * history also records the computer opponent's commands, which are excluded.
 */
export function acceptedCommands(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const diagnostics = "/src/diagnostics.ts";
    const session = "/src/game/session.ts";
    const { diagnosticReport } = await import(/* @vite-ignore */ diagnostics);
    const { view } = await import(/* @vite-ignore */ session);
    return diagnosticReport(view.state)
      .recentCommands.filter((c: { playerId: number }) => c.playerId === 0)
      .map((c: { type: string }) => c.type);
  });
}

/** Moves keyboard focus to the page body, as after clicking the battlefield. */
export const focusBody = (page: Page) =>
  page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

/**
 * The tag name of the focused element, for recording focus fixup. Chromium
 * moves focus off a hidden or disabled control a few milliseconds later, not
 * at once, so poll this rather than reading it once.
 */
export const focusedTag = (page: Page) =>
  page.evaluate(() => document.activeElement?.tagName ?? "none");

const CDP_KEYS = {
  Space: { key: " ", code: "Space", windowsVirtualKeyCode: 32, text: " " },
  Enter: { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" },
} as const;
export type BackToBackKey = keyof typeof CDP_KEYS;
const cdpSessions = new WeakMap<Page, CDPSession>();

/**
 * Presses `first` and then `second` as real keyboard input, without waiting
 * between them, the way a fast second press arrives. `page.keyboard` waits for
 * each event and so arrives after Chromium's focus fixup (3–23 ms after a
 * control hides itself, issue #31); these presses reach the browser 0–6 ms
 * after the first one's activation, while focus is still stale.
 *
 * Returns the element each keydown targeted (for example "BUTTON#start"), so
 * a test can require that the second key really reached the stale control
 * rather than passing because focus had already moved to the page.
 */
export async function pressBackToBack(
  page: Page,
  first: BackToBackKey,
  second: BackToBackKey,
) {
  // One session per page, closed with the page.
  let cdp = cdpSessions.get(page);
  if (!cdp) {
    cdp = await page.context().newCDPSession(page);
    cdpSessions.set(page, cdp);
  }
  const send = (type: "keyDown" | "keyUp", name: BackToBackKey) => {
    const { text, ...key } = CDP_KEYS[name];
    return cdp.send(
      "Input.dispatchKeyEvent",
      type === "keyDown" ? { type, ...key, text } : { type, ...key },
    );
  };
  // Record keydown targets before the page's own handlers run.
  await page.evaluate(() => {
    const w = window as unknown as { __keydownTargets?: string[] };
    if (!w.__keydownTargets)
      window.addEventListener(
        "keydown",
        (event) => {
          const el = event.target as HTMLElement;
          w.__keydownTargets!.push(
            el.id ? `${el.tagName}#${el.id}` : el.tagName,
          );
        },
        true,
      );
    w.__keydownTargets = [];
  });
  await Promise.all([
    send("keyDown", first),
    send("keyUp", first),
    send("keyDown", second),
    send("keyUp", second),
  ]);
  const [firstTarget, secondTarget] = await page.evaluate(
    () =>
      (window as unknown as { __keydownTargets: string[] }).__keydownTargets,
  );
  return { firstTarget, secondTarget };
}

/**
 * Runs an action that closes the Field manual and waits for the dialog's
 * close event. `openPausingDialog` restores the earlier pause state as soon
 * as the dialog's `open` attribute is removed (#59), and the close event is
 * queued after that, so once it has run every close handler has finished
 * and the pause state is final.
 */
export async function closeManual(page: Page, action: () => Promise<unknown>) {
  await page.evaluate(() => {
    const w = window as unknown as { __manualClosed: boolean };
    w.__manualClosed = false;
    document
      .getElementById("help-dialog")!
      .addEventListener("close", () => (w.__manualClosed = true), {
        once: true,
      });
  });
  await action();
  await page.waitForFunction(
    () => (window as unknown as { __manualClosed: boolean }).__manualClosed,
  );
}
