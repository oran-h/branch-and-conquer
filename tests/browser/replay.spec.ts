import { expect, test, type Page } from "@playwright/test";

// Same tick-to-mm:ss convention as the HUD match clock (20 ticks/second).
const clock = (tick: number) => {
  const seconds = Math.floor(tick / 20);
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
};

// A jump re-runs the match from its start a few milliseconds a frame.
const SEEK = { timeout: 90_000 };

const liveState = (page: Page) =>
  page.evaluate(() => JSON.stringify(window.__BAC__!.snapshot().state));
const replayTick = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state.tick);

/**
 * Plays a real match to its end: Blue gives one order through the panel, then
 * stays idle while the opponent attacks. Returns the final tick.
 */
async function finishedMatch(page: Page): Promise<number> {
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.locator("#home").click();
  await page.locator("#produce-soldier").click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  for (let i = 0; i < 4; i++) {
    const end = await page.evaluate(() => window.__BAC__!.advance(12000));
    if (end.outcome !== "playing") break;
  }
  await expect(page.locator("#result-screen")).toBeVisible();
  return replayTick(page);
}

test("a finished match can be watched again, paused, sped up and sought", async ({
  page,
}, info) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const end = await finishedMatch(page);
  const finalState = await liveState(page);
  const watch = page.getByRole("button", { name: "Watch replay" });
  const toggle = page.locator("#replay-toggle");
  const seek = page.locator("#replay-seek");
  await expect(watch).toBeVisible();
  await page.screenshot({
    path: info.outputPath("result-card-watch-replay.png"),
  });

  // The result card offers the replay; opening it hides the card and the
  // command panel, shows the controls and puts focus on them.
  await watch.click();
  await expect(page.locator("#result-screen")).toBeHidden();
  await expect(page.locator("#replay-bar")).toBeVisible();
  await expect(toggle).toBeFocused();
  await expect(page.locator(".sidebar")).toHaveJSProperty("inert", true);

  // It starts playing at once, so how far it has got depends on the machine.
  // Only check that it keeps going; exact clocks below wait for a pause.
  await expect.poll(() => replayTick(page)).toBeGreaterThan(0);
  const playing = await replayTick(page);
  await expect.poll(() => replayTick(page)).toBeGreaterThan(playing);

  // Watching cannot give an order: the same order the player gave is refused.
  const refused = await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { issue, view } = await import(/* @vite-ignore */ path);
    const hq = view.state.entities.find(
      (e: { owner: number; kind: string }) =>
        e.owner === 0 && e.kind === "headquarters",
    );
    return issue({ type: "produce", headquartersId: hq.id, kind: "soldier" });
  });
  expect(refused).toBe(false);

  // Pause, go back to the start explicitly, then step exact ticks.
  await toggle.click();
  await expect(toggle).toContainText("Play");
  await seek.fill("0");
  await expect.poll(() => replayTick(page), SEEK).toBe(0);
  await expect(page.locator("#replay-time")).toHaveText(
    `00:00 / ${clock(end)}`,
  );
  await expect(seek).toHaveAttribute(
    "aria-valuetext",
    `00:00 of ${clock(end)}`,
  );
  // Skip using a mouse, then the native keyboard activation. The paused
  // replay remains paused, and the start boundary never goes negative.
  const back = page.getByRole("button", {
    name: "Back 10 seconds",
    exact: true,
  });
  const forward = page.getByRole("button", {
    name: "Forward 10 seconds",
    exact: true,
  });
  await forward.click();
  await expect.poll(() => replayTick(page), SEEK).toBe(200);
  await expect(toggle).toContainText("Play");
  await page.keyboard.press("Shift+Tab");
  await expect(back).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(() => replayTick(page), SEEK).toBe(0);
  await back.press("Enter");
  await expect.poll(() => replayTick(page), SEEK).toBe(0);
  await expect(back).toBeFocused();
  await page.screenshot({ path: info.outputPath("replay-skip-controls.png") });
  const bar = await page.locator("#replay-bar").boundingBox();
  expect(bar).not.toBeNull();
  for (const control of [
    back,
    forward,
    seek,
    toggle,
    page.locator("#replay-close"),
  ]) {
    const box = (await control.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(bar!.x);
    expect(box.x + box.width).toBeLessThanOrEqual(bar!.x + bar!.width + 1);
    expect(box.y + box.height).toBeLessThanOrEqual(bar!.y + bar!.height + 1);
  }
  await page.evaluate(() => window.__BAC__!.advance(600));
  expect(await replayTick(page)).toBe(600);
  await expect(page.locator("#replay-time")).toHaveText(
    `${clock(600)} / ${clock(end)}`,
  );

  await expect(seek).toHaveAttribute(
    "aria-valuetext",
    `00:30 of ${clock(end)}`,
  );

  // A dialog that pauses the match holds the replay while it is open, and
  // leaves it as the player had it. First while the replay is paused...
  const helpDialog = page.locator("#help-dialog");
  await page.locator("#help").click();
  await expect(helpDialog).toBeVisible();
  await page.waitForTimeout(500);
  expect(await replayTick(page)).toBe(600);
  await page.getByRole("button", { name: "Close field manual" }).click();
  await expect(helpDialog).toBeHidden();
  await expect(toggle).toContainText("Play");
  await page.waitForTimeout(500);
  expect(await replayTick(page)).toBe(600);

  // ...then while it is playing: it stands still behind the dialog and carries
  // on when the dialog closes.
  await toggle.click();
  await expect(toggle).toContainText("Pause");
  await page.locator("#help").click();
  await expect(helpDialog).toBeVisible();
  const held = await replayTick(page);
  await page.waitForTimeout(700);
  expect(await replayTick(page)).toBe(held);
  await page.getByRole("button", { name: "Close field manual" }).click();
  await expect(helpDialog).toBeHidden();
  await expect(toggle).toContainText("Pause");
  await expect.poll(() => replayTick(page)).toBeGreaterThan(held);
  await toggle.click();
  await expect(toggle).toContainText("Play");

  // The slider follows playback even while it keeps keyboard focus: seek,
  // keep the slider focused, resume with Space and watch the value move.
  await seek.fill("300");
  await expect.poll(() => replayTick(page), SEEK).toBe(300);
  await expect(seek).toBeFocused();
  const before = Number(await seek.inputValue());
  expect(before).toBe(300);
  await page.keyboard.press("Space");
  await expect(toggle).toContainText("Pause");
  // Playback speed depends on the machine, so ask only that the slider and the
  // replay have both moved on from where they were and still agree. One
  // browser-side sample reads both at the same moment. A slider stuck at 300
  // never gets past the baseline.
  await expect
    .poll(async () => {
      const position = await seek.evaluate((slider: HTMLInputElement) => ({
        tick: Number(slider.value),
        text: slider.getAttribute("aria-valuetext"),
      }));
      if (position.text !== `${clock(position.tick)} of ${clock(end)}`)
        return false;
      return page.evaluate((from) => {
        const value = Number(
          (document.getElementById("replay-seek") as HTMLInputElement).value,
        );
        const tick = window.__BAC__!.snapshot().state.tick;
        return value > from && tick > from && Math.abs(tick - value) < 100;
      }, before);
    })
    .toBe(true);
  await toggle.click();
  await expect(toggle).toContainText("Play");

  // Native keyboard seeking keeps the spoken time in sync with the slider.
  await seek.fill("300");
  await expect.poll(() => replayTick(page), SEEK).toBe(300);
  await seek.press("ArrowLeft");
  await expect.poll(() => replayTick(page), SEEK).toBe(299);
  await expect(seek).toHaveAttribute(
    "aria-valuetext",
    `00:14 of ${clock(end)}`,
  );

  // A cancelled pointer gesture discards its preview without committing
  // a seek or moving keyboard focus. Inject the cancellation so Chromium
  // does not depend on a host touch gesture.
  const touch = { pointerId: 1, pointerType: "touch" };
  await seek.dispatchEvent("pointerdown", touch);
  await seek.evaluate((input: HTMLInputElement) => {
    input.value = "600";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect(seek).toHaveValue("600");
  await expect(page.locator("#replay-time")).toHaveText(
    `00:30 / ${clock(end)}`,
  );
  await seek.dispatchEvent("pointercancel", touch);
  await expect(seek).toHaveValue("299");
  await expect(seek).toBeFocused();
  await expect(seek).toHaveAttribute(
    "aria-valuetext",
    `00:14 of ${clock(end)}`,
  );
  await expect(page.locator("#replay-time")).toHaveText(
    `00:14 / ${clock(end)}`,
  );
  expect(await replayTick(page)).toBe(299);

  // While a pointer drag is held, announce its preview rather than the
  // replay's old position. Ordinary UI updates must not overwrite it.
  const bounds = (await seek.boundingBox())!;
  await page.mouse.move(
    bounds.x + bounds.width / 4,
    bounds.y + bounds.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    bounds.x + bounds.width / 3,
    bounds.y + bounds.height / 2,
  );
  const preview = Number(await seek.inputValue());
  expect(preview).toBeGreaterThan(300);
  await expect(seek).toHaveAttribute(
    "aria-valuetext",
    `${clock(preview)} of ${clock(end)}`,
  );
  await expect(page.locator("#replay-time")).toHaveText(
    `${clock(preview)} / ${clock(end)}`,
  );
  // Advance the paused replay explicitly to exercise a refresh during drag.
  await page.evaluate(() => window.__BAC__!.advance(20));
  await expect(seek).toHaveValue(String(preview));
  await expect(seek).toHaveAttribute(
    "aria-valuetext",
    `${clock(preview)} of ${clock(end)}`,
  );
  await page.screenshot({ path: info.outputPath("replay-seek-preview.png") });
  await page.mouse.up();
  await expect.poll(() => replayTick(page), SEEK).toBe(preview);
  await expect(seek).toHaveAttribute(
    "aria-valuetext",
    `${clock(preview)} of ${clock(end)}`,
  );

  // Change the speed.
  await page.locator('[data-replay-speed="4"]').click();
  await expect(page.locator('[data-replay-speed="4"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator('[data-replay-speed="1"]')).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await page.screenshot({ path: info.outputPath("replay-viewer.png") });

  // Seeking forward, then back, lands on the asked tick.
  const middle = Math.floor(end / 2);
  await seek.fill(String(middle));
  await expect.poll(() => replayTick(page), SEEK).toBe(middle);
  await expect(page.locator("#replay-time")).toHaveText(
    `${clock(middle)} / ${clock(end)}`,
  );
  await seek.fill("300");
  await expect.poll(() => replayTick(page), SEEK).toBe(300);
  await expect(page.locator("#replay-time")).toHaveText(
    `${clock(300)} / ${clock(end)}`,
  );

  await expect(seek).toHaveAttribute(
    "aria-valuetext",
    `00:15 of ${clock(end)}`,
  );

  // Seeking to the end ends in exactly the state the match ended in.
  await seek.fill(String(end - 100));
  await expect.poll(() => replayTick(page), SEEK).toBe(end - 100);
  await forward.click();
  await expect(toggle).toContainText("Play");
  await expect(page.locator('[data-replay-speed="4"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator("#replay-status")).toContainText(
    "matches the recorded match",
    SEEK,
  );
  await expect(seek).toHaveAttribute(
    "aria-valuetext",
    `${clock(end)} of ${clock(end)}`,
  );
  expect(await replayTick(page)).toBe(end);
  expect(await liveState(page)).toBe(finalState);
  await expect(page.locator("#result-screen")).toBeHidden();

  // Retain the slider-to-end path as well as reaching the end with a skip.
  await back.click();
  await expect.poll(() => replayTick(page), SEEK).toBe(end - 200);
  await seek.fill(String(end));
  await expect(page.locator("#replay-status")).toContainText(
    "matches the recorded match",
    SEEK,
  );
  expect(await liveState(page)).toBe(finalState);

  // Back to results shows the finished match again, unchanged, with focus on
  // the button that opened the replay.
  await page.locator("#replay-close").click();
  await expect(page.locator("#replay-bar")).toBeHidden();
  await expect(page.locator("#result-screen")).toBeVisible();
  await expect(page.locator(".sidebar")).toHaveJSProperty("inert", false);
  await expect(watch).toBeFocused();
  expect(await liveState(page)).toBe(finalState);

  // Escape closes a replay too, with the same focus.
  await watch.click();
  await expect(page.locator("#replay-bar")).toBeVisible();
  await expect(toggle).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator("#replay-bar")).toBeHidden();
  await expect(page.locator("#result-screen")).toBeVisible();
  await expect(watch).toBeFocused();

  // A new match starts normally and has nothing to watch until it ends.
  await page.getByRole("button", { name: /Play again/ }).click();
  await expect(page.locator("#result-screen")).toBeHidden();
  await expect(page.locator("#replay-bar")).toBeHidden();
  expect(await replayTick(page)).toBeLessThan(100);
  expect(errors).toEqual([]);
});
