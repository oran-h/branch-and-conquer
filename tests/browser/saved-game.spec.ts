import { expect, test, type Page } from "@playwright/test";
import { TWO_RESTART_BUDGET, openGame } from "./keyboard-match";

const SLOT = "bac-saved-game";
const HEADQUARTERS = 1;

const slot = (page: Page) =>
  page.evaluate((key) => localStorage.getItem(key), SLOT);

/** Starts a skirmish, queues a unit and sends the Sentinels away, then pauses. */
async function startBusyMatchPaused(page: Page) {
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  await page.evaluate(
    async ([hq]) => {
      const path = "/src/game/session.ts";
      const { issue } = await import(/* @vite-ignore */ path);
      issue({ type: "produce", headquartersId: hq, kind: "soldier" });
      issue({
        type: "move",
        entityIds: [3, 4, 5],
        destination: { x: 20000, y: 12000 },
      });
    },
    [HEADQUARTERS],
  );
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.evaluate(() => window.__BAC__!.advance(60));
  await expect(page.locator("#paused-banner")).toBeVisible();
}

test("Save and leave, then Continue, returns to the same paused match", async ({
  page,
}, info) => {
  test.setTimeout(TWO_RESTART_BUDGET);
  const errors = await openGame(page);
  const menu = page.getByRole("navigation", { name: "Main menu" });
  // Control: with an empty slot there is nothing to continue.
  await expect(
    menu.getByRole("button", { name: /Continue saved match/ }),
  ).toBeHidden();

  await startBusyMatchPaused(page);
  // The banner gained a button: every action must still fit inside it, and
  // the banner inside the window.
  const banner = (await page.locator("#paused-banner").boundingBox())!;
  const window_ = page.viewportSize()!;
  expect(banner.x).toBeGreaterThanOrEqual(0);
  expect(banner.x + banner.width).toBeLessThanOrEqual(window_.width);
  // Only rendered actions: Restart Nuke stays hidden until a restart is armed.
  for (const action of await page
    .locator(".pause-actions button:visible")
    .all()) {
    const box = (await action.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(banner.x);
    expect(box.x + box.width).toBeLessThanOrEqual(banner.x + banner.width);
  }
  await page.locator("#paused-banner").screenshot({
    path: info.outputPath(
      `pause-banner-${window_.width}x${window_.height}.png`,
    ),
  });
  const before = await page.evaluate(() => window.__BAC__!.snapshot().state);
  expect(before.entities.some((e) => e.queue.length > 0)).toBe(true);
  const moving = before.entities.find(
    (entity) =>
      entity.owner === 0 &&
      entity.order.type === "move" &&
      entity.movement?.path.length,
  );
  expect(moving, "a player move still has a path when saved").toBeDefined();

  await page.getByRole("button", { name: "Save and leave" }).click();
  await expect(page.locator("#start-screen")).toBeVisible();
  const continueButton = menu.getByRole("button", {
    name: /Continue saved match/,
  });
  await expect(continueButton).toBeVisible();
  await expect(continueButton).toContainText("Verdant Divide");
  expect(await slot(page)).not.toBeNull();
  // Continue adds a row to the compact command-panel menu. Check its real
  // saved-match summary as well as the empty-slot menu on short screens.
  const originalViewport = page.viewportSize()!;
  const viewports =
    info.project.name === "desktop"
      ? [
          originalViewport,
          { width: 1440, height: 700 },
          { width: 1280, height: 732 },
        ]
      : [originalViewport];
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await expect(continueButton).toBeInViewport();
    const overlay = page.locator("#start-screen");
    expect(
      await overlay.evaluate((el) => el.scrollHeight <= el.clientHeight),
    ).toBe(true);
    const bounds = (await overlay.boundingBox())!;
    for (const control of await overlay
      .locator("button:visible, select:visible")
      .all()) {
      const box = (await control.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(bounds.y);
      expect(box.y + box.height).toBeLessThanOrEqual(bounds.y + bounds.height);
    }
    await page.screenshot({
      path: info.outputPath(
        `continue-${viewport.width}x${viewport.height}.png`,
      ),
    });
  }
  await page.setViewportSize(originalViewport);

  await continueButton.click();
  await expect(page.locator("#start-screen")).toBeHidden();
  // It comes back paused, in exactly the saved state.
  await expect(page.locator("#paused-banner")).toBeVisible();
  const after = await page.evaluate(() => window.__BAC__!.snapshot().state);
  expect(after).toEqual(before);

  // Resuming runs the same match on from that tick.
  await page.getByRole("button", { name: /^Resume/ }).click();
  await page.waitForFunction(
    ({ id, x, y }) => {
      const unit = window
        .__BAC__!.snapshot()
        .state.entities.find((entity) => entity.id === id);
      return unit && (unit.x !== x || unit.y !== y);
    },
    { id: moving!.id, x: moving!.x, y: moving!.y },
  );
  expect(errors).toEqual([]);
});

test("incompatible rules and behavior revisions are refused without deleting the slot", async ({
  page,
}) => {
  test.setTimeout(TWO_RESTART_BUDGET);
  const errors = await openGame(page);
  await startBusyMatchPaused(page);
  await page.getByRole("button", { name: "Save and leave" }).click();
  await expect(page.locator("#start-screen")).toBeVisible();

  const current = (await slot(page))!;
  const continueButton = page.getByRole("button", {
    name: /Continue saved match/,
  });
  for (const [override, reason] of [
    [{ rules: "00000000" }, "different game rules"],
    [{ behaviorVersion: 1 }, "different version of the game engine"],
  ] as const) {
    const edited = JSON.stringify({ ...JSON.parse(current), ...override });
    await page.evaluate(({ key, value }) => localStorage.setItem(key, value), {
      key: SLOT,
      value: edited,
    });
    await page.reload();
    await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
    await expect(continueButton).toBeVisible();
    await continueButton.click();
    await expect(page.locator("#continue-note")).toContainText(reason);
    await expect(page.locator("#start-screen")).toBeVisible();
    expect(await slot(page)).toBe(edited);
  }
  // Restoring the current envelope still resumes the saved game.
  const envelope = JSON.parse(current);
  expect(envelope.behaviorVersion).toBe(2);
  await page.evaluate(({ key, value }) => localStorage.setItem(key, value), {
    key: SLOT,
    value: current,
  });
  await continueButton.click();
  await expect(page.locator("#paused-banner")).toBeVisible();
  expect(await page.evaluate(() => window.__BAC__!.snapshot().state)).toEqual(
    JSON.parse(envelope.snapshot),
  );
  expect(errors).toEqual([]);
});

test("two incompatible notices keep each refusal readable in the compact stack (#909)", async ({
  page,
}, info) => {
  test.setTimeout(TWO_RESTART_BUDGET);
  test.skip(
    info.project.name !== "desktop",
    "Compact notice geometry is checked at both desktop sizes.",
  );
  const errors = await openGame(page);
  await startBusyMatchPaused(page);
  await page.getByRole("button", { name: "Save and leave" }).click();
  await expect(page.locator("#start-screen")).toBeVisible();

  // Stage the same foreign-rules envelope as both the manual slot and the
  // recovery checkpoint, so both loaders refuse it and both notices appear.
  await page.evaluate(
    ({ slotKey, recoveryKey }) => {
      const envelope = JSON.parse(localStorage.getItem(slotKey)!);
      envelope.rules = "00000000";
      const text = JSON.stringify(envelope);
      localStorage.setItem(slotKey, text);
      localStorage.setItem(
        recoveryKey,
        JSON.stringify({ match: "Verdant Divide", save: text }),
      );
    },
    { slotKey: SLOT, recoveryKey: "bac-recovery" },
  );
  const staged = await slot(page);
  await page.reload();
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));

  const overlay = page.locator("#start-screen");
  const recover = page.getByRole("button", { name: "Recover previous match" });
  const continueButton = page.getByRole("button", {
    name: /Continue saved match/,
  });
  const originalViewport = page.viewportSize()!;
  for (const viewport of [
    { width: 1366, height: 768 },
    { width: 1920, height: 1080 },
  ]) {
    await page.setViewportSize(viewport);
    await expect(recover).toBeEnabled();
    await continueButton.click();
    const continueNote = page.locator("#continue-note");
    await expect(continueNote).toContainText("different game rules");
    await recover.click();
    const recoveryNote = page.locator("#recovery-note");
    await expect(recoveryNote).toContainText("different game rules");

    // The refusal text has real height, and reading it is reachable through
    // the stack's own scrolling. The outer Start Screen stays scroll-free.
    for (const note of [continueNote, recoveryNote]) {
      await note.scrollIntoViewIfNeeded();
      await expect(note).toBeInViewport();
      const box = (await note.boundingBox())!;
      expect(
        box.height,
        `${viewport.width}px refusal text height`,
      ).toBeGreaterThan(12);
    }
    expect(
      await overlay.evaluate((el) => el.scrollHeight <= el.clientHeight),
    ).toBe(true);
    await expect(recover).toBeVisible();
    await page.screenshot({
      path: info.outputPath(`notices-${viewport.width}x${viewport.height}.png`),
    });
  }
  await page.setViewportSize(originalViewport);

  // Refusals keep both stored checkpoints byte-for-byte.
  expect(await slot(page)).toBe(staged);
  expect(await page.evaluate(() => localStorage.getItem("bac-recovery"))).toBe(
    JSON.stringify({ match: "Verdant Divide", save: staged }),
  );
  expect(errors).toEqual([]);
});

test("a continued match that ends clears the slot, so Continue is gone", async ({
  page,
}) => {
  test.setTimeout(TWO_RESTART_BUDGET);
  await openGame(page);
  await startBusyMatchPaused(page);
  await page.getByRole("button", { name: "Save and leave" }).click();
  await page.getByRole("button", { name: /Continue saved match/ }).click();
  await expect(page.locator("#paused-banner")).toBeVisible();
  expect(await slot(page)).not.toBeNull();

  // Staged loss: the next tick removes the headquarters (as in
  // match-summary.spec.ts).
  await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ path);
    view.state.entities.find(
      (e: { owner: number; kind: string }) =>
        e.owner === 0 && e.kind === "headquarters",
    ).health = 0;
  });
  await page.evaluate(() => window.__BAC__!.advance(1));
  await expect(page.locator("#result-screen")).toBeVisible();
  await expect.poll(() => slot(page)).toBeNull();
  await page.locator("#result-menu").click();
  await expect(
    page.getByRole("button", { name: /Continue saved match/ }),
  ).toBeHidden();
});

test("Continue restores saved control groups per slot while keeping selection, press timing, and new matches clean (#852)", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const errors = await openGame(page);
  const menu = page.getByRole("navigation", { name: "Main menu" });

  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);

  // Move Sentinels away from headquarters so double-pressing group 1 visibly shifts the camera.
  const soldiers = await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { issue, view } = await import(/* @vite-ignore */ path);
    const ids = view.state.entities
      .filter(
        (e: { owner: number; kind: string }) =>
          e.owner === 0 && e.kind === "soldier",
      )
      .map((e: { id: number }) => e.id)
      .sort((a: number, b: number) => a - b);
    issue({
      type: "move",
      entityIds: ids,
      destination: { x: 24000, y: 12000 },
    });
    return ids as number[];
  });
  await page.evaluate(() => window.__BAC__!.advance(60));
  const [s1, s2] = soldiers as [number, number, number];

  // Assign Group 1 ([s1, s2]) and Group 2 ([s1, HQ]), sharing s1 across both.
  await page.evaluate(
    async (ids) => {
      const path = "/src/game/session.ts";
      const { view } = await import(/* @vite-ignore */ path);
      view.selected = ids;
    },
    [s1, s2],
  );
  await page.keyboard.press("Shift+Digit1");
  await page.evaluate(
    async (ids) => {
      const path = "/src/game/session.ts";
      const { view } = await import(/* @vite-ignore */ path);
      view.selected = ids;
    },
    [s1, HEADQUARTERS],
  );
  await page.keyboard.press("Shift+Digit2");
  await expect(page.locator("#control-group-1 strong")).toHaveText("2");
  await expect(page.locator("#control-group-2 strong")).toHaveText("2");

  // Save to Slot 1 and leave.
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.getByRole("button", { name: "Save and leave" }).click();
  await expect(page.locator("#start-screen")).toBeVisible();

  // A new match still starts with empty control groups; save a distinct Group 3 to Slot 2.
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  await expect(page.locator("#control-groups")).toBeHidden();
  await page.getByRole("button", { name: /Headquarters/ }).click();
  await page.keyboard.press("Shift+Digit3");
  await expect(page.locator("#control-group-3 strong")).toHaveText("1");
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.getByRole("button", { name: "Save and leave" }).click();
  const savePicker = page.getByRole("dialog", { name: "Choose a save slot" });
  await savePicker.getByRole("button", { name: "Slot 2 Empty" }).click();
  await expect(page.locator("#start-screen")).toBeVisible();

  // Continue Slot 1: control groups appear while paused, selection stays empty.
  await menu.getByRole("button", { name: /Continue saved match/ }).click();
  const continuePicker = page.getByRole("dialog", {
    name: "Continue a saved match",
  });
  await continuePicker.getByRole("button", { name: /^Slot 1/ }).click();
  await expect(page.locator("#paused-banner")).toBeVisible();
  await expect(page.locator("#control-groups")).toBeVisible();
  await expect(page.locator("#control-group-1 strong")).toHaveText("2");
  await expect(page.locator("#control-group-2 strong")).toHaveText("2");
  await expect(page.locator("#control-group-3")).toBeHidden();
  expect(
    await page.evaluate(() => window.__BAC__!.snapshot().selected),
  ).toEqual([]);

  // Unpause: recall both restored groups and verify double-press centers cleanly.
  await page.getByRole("button", { name: /Resume match/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
  const hqBefore = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);

  await page.keyboard.press("Digit2");
  await expect
    .poll(() =>
      page.evaluate(() => [...window.__BAC__!.snapshot().selected].sort()),
    )
    .toEqual([HEADQUARTERS, s1].sort((a, b) => a - b));

  await page.keyboard.press("Digit1");
  await expect
    .poll(() =>
      page.evaluate(() => [...window.__BAC__!.snapshot().selected].sort()),
    )
    .toEqual([s1, s2].sort((a, b) => a - b));
  // First press on Group 1 selects without centering camera.
  expect(await page.evaluate(() => window.__BAC__!.screenPoint(1)!)).toEqual(
    hqBefore,
  );
  // Two quick presses within the double-press window center onto the moved Sentinels.
  await page.keyboard.press("Escape");
  await page.evaluate(() => {
    const pause = (ms: number) => {
      const end = performance.now() + ms;
      while (performance.now() < end) {
        // Keep the synthetic key pair inside DOUBLE_PRESS_MS under software rendering.
      }
    };
    for (const code of ["Digit1", "Digit1"]) {
      for (const type of ["keydown", "keyup"]) {
        document.body.dispatchEvent(
          new KeyboardEvent(type, { code, key: "1", bubbles: true }),
        );
        pause(20);
      }
    }
  });
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.screenPoint(1)!))
    .not.toEqual(hqBefore);

  // Return to menu and Continue Slot 2: Slot 2 kept its own independent Group 3.
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.getByRole("button", { name: "Main menu" }).click();
  await page
    .getByRole("dialog", { name: "Leave this match?" })
    .getByRole("button", { name: "Leave match" })
    .click();
  await menu.getByRole("button", { name: /Continue saved match/ }).click();
  await continuePicker.getByRole("button", { name: /^Slot 2/ }).click();
  await expect(page.locator("#paused-banner")).toBeVisible();
  await expect(page.locator("#control-group-3 strong")).toHaveText("1");
  await expect(page.locator("#control-group-1")).toBeHidden();
  await expect(page.locator("#control-group-2")).toBeHidden();
  expect(errors).toEqual([]);
});
