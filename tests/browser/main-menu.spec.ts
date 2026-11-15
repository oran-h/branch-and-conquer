import { expect, test, type Page } from "@playwright/test";
import { PAN_SPEED_FACTORS } from "../../apps/web/src/settings";

const menu = (page: Page) =>
  page.getByRole("navigation", { name: "Main menu" });
const settingsDialog = (page: Page) =>
  page.getByRole("dialog", { name: "Settings" });
const stored = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem("bac-settings") ?? "{}"));

/**
 * Opens the game, optionally with localStorage already holding `storage`
 * (written before any page script runs), so persistence is tested without
 * a second page load.
 */
async function open(page: Page, storage?: Record<string, string>) {
  if (storage)
    await page.addInitScript((items) => {
      for (const [key, value] of Object.entries(items))
        localStorage.setItem(key, value);
    }, storage);
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
}

test("changes settings from the menu, applies them immediately and saves them", async ({
  page,
}) => {
  // Reuse this boot to keep the corrupt/legacy settings UI regression at both sizes.
  await open(page, { "bac-settings": "{not json", "bac-sound": "off" });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await expect(menu(page)).toBeVisible();
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(settingsDialog(page)).toBeVisible();
  await expect(page.getByLabel("Sound effects")).not.toBeChecked();
  await expect(page.getByRole("slider", { name: "Volume" })).toHaveValue("80");
  await expect(page.getByRole("radio", { name: "Normal" })).toBeChecked();

  // Restore the original on-to-off-to-on control sequence after the fallback checks.
  await page.getByLabel("Sound effects").check();
  await page.getByLabel("Sound effects").uncheck();
  await expect(page.locator("#audio")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("slider", { name: "Volume" })).toBeDisabled();
  await page.getByLabel("Sound effects").check();
  await page.getByRole("slider", { name: "Volume" }).fill("35");
  await expect(page.locator("#setting-volume-value")).toHaveText("35%");
  await page.getByText("Fast", { exact: true }).click();
  expect(await stored(page)).toEqual({
    sound: true,
    volume: 35,
    panSpeed: "fast",
  });

  await page.getByRole("button", { name: /Done/ }).click();
  await expect(settingsDialog(page)).toBeHidden();
  // The top-bar sound toggle and the dialog share one setting.
  await page.locator("#audio").click();
  expect(await stored(page)).toEqual({
    sound: false,
    volume: 35,
    panSpeed: "fast",
  });
  expect(errors).toEqual([]);
});

test("restores saved settings when the game loads", async ({ page }) => {
  // Exactly what the previous test saved.
  await open(page, {
    "bac-settings": JSON.stringify({
      sound: false,
      volume: 35,
      panSpeed: "fast",
    }),
  });
  await expect(page.locator("#audio")).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByLabel("Sound effects")).not.toBeChecked();
  await expect(page.getByRole("slider", { name: "Volume" })).toHaveValue("35");
  await expect(page.getByRole("radio", { name: "Fast" })).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(settingsDialog(page)).toBeHidden();
});

test("opens the field manual from the menu without starting the match", async ({
  page,
}) => {
  await open(page);
  await menu(page).getByRole("button", { name: "How to play" }).click();
  await expect(page.getByRole("dialog")).toContainText("Field manual");
  await page.getByRole("button", { name: "Close field manual" }).click();
  await expect(menu(page)).toBeVisible();
  expect(await page.evaluate(() => window.__BAC__!.snapshot().state.tick)).toBe(
    0,
  );
});

test("Settings from the pause panel keeps the match paused", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page
    .locator("#paused-banner")
    .getByRole("button", { name: "Settings" })
    .click();
  await expect(settingsDialog(page)).toBeVisible();
  await page.getByRole("button", { name: /Done/ }).click();
  await expect(settingsDialog(page)).toBeHidden();
  await expect(page.locator("#paused-banner")).toBeVisible();
});

test("returns to the menu from the pause panel with a fresh match", async ({
  page,
}) => {
  // Returning to the menu resets the match and rebuilds the battlefield, the
  // same work as Restart. The trusted container measured about 16 s to load
  // and about 12 s for this reset at 1920x1080 (review of 1876df6), which
  // leaves no margin in the default 30 s.
  test.setTimeout(60_000);
  await open(page);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await expect(menu(page)).toBeHidden();
  await page.evaluate(() => window.__BAC__!.advance(40));
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  await expect(page.locator("#selection-title")).toHaveText("Headquarters");

  await page.getByRole("button", { name: /^Pause/ }).click();
  await expect(page.locator("#paused-banner")).toBeVisible();

  await page.getByRole("button", { name: "Main menu" }).click();
  await expect(menu(page)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Start skirmish" }),
  ).toBeFocused();
  await expect(page.locator("#paused-banner")).toBeHidden();
  const snapshot = await page.evaluate(() => window.__BAC__!.snapshot());
  expect(snapshot.state.tick).toBe(0);
  expect(snapshot.selected).toEqual([]);
  // The match stays stopped on the menu.
  expect(await page.evaluate(() => window.__BAC__!.advance(5).advanced)).toBe(
    0,
  );

  await page.getByRole("button", { name: "Start skirmish" }).click();
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.snapshot().state.tick))
    .toBeGreaterThan(0);
});

test("returns to the menu from the result screen", async ({ page }) => {
  test.setTimeout(120000);
  await open(page);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  // Without player input the opponent wins.
  const end = await page.evaluate(() => window.__BAC__!.advance(12000));
  expect(end.outcome).toBe("red");
  await expect(page.locator("#result-screen")).toBeVisible();

  await page.getByRole("button", { name: "Main menu" }).click();
  await expect(page.locator("#result-screen")).toBeHidden();
  await expect(menu(page)).toBeVisible();
  const state = await page.evaluate(() => window.__BAC__!.snapshot().state);
  expect(state.outcome).toBe("playing");
  expect(state.tick).toBe(0);
});

test("toggles full screen from the menu and the pause panel", async ({
  page,
}) => {
  await open(page);
  const fullscreen = () =>
    page.evaluate(() => document.fullscreenElement !== null);
  const menuButton = menu(page).getByRole("button", { name: /full screen/i });
  await menuButton.click();
  await expect.poll(fullscreen).toBe(true);
  await expect(menuButton).toHaveText("Exit full screen");
  await expect(menuButton).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  const pauseButton = page
    .locator("#paused-banner")
    .getByRole("button", { name: /full screen/i });
  await expect(pauseButton).toHaveText("Exit full screen");
  await pauseButton.click();
  await expect.poll(fullscreen).toBe(false);
  await expect(pauseButton).toHaveText("Full screen");
  // Toggling full screen leaves the match paused.
  await expect(page.locator("#paused-banner")).toBeVisible();
});

test("Escape closes a dialog without also clearing the battlefield selection", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: /Select combat units/ }).click();
  const selected = async () =>
    (await page.evaluate(() => window.__BAC__!.snapshot().selected)).length;
  await expect.poll(selected).toBe(3);
  await page.getByRole("button", { name: /^Pause/ }).click();
  for (const open of ["Settings", "Field manual"] as const) {
    if (open === "Settings")
      await page
        .locator("#paused-banner")
        .getByRole("button", { name: "Settings" })
        .click();
    else await page.getByRole("button", { name: "How to play" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    if (open === "Settings")
      await page.getByRole("slider", { name: "Volume" }).focus();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    expect(await selected()).toBe(3);
  }
  await expect(page.locator("#paused-banner")).toBeVisible();
});

test("camera pan speed: Normal keeps the previous speed and each setting scales panning", async ({
  page,
}) => {
  await open(page);
  // The previous fixed factor was 0.55 world pixels per millisecond.
  expect(PAN_SPEED_FACTORS.normal).toBe(0.55);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  // Drive the real camera's pan() with a fixed 100 ms step and only D held,
  // so the result does not depend on frame timing or the map edge.
  const moved = await page.evaluate(async () => {
    const renderer = "/src/game/create-renderer.ts";
    const settingsModule = "/src/settings.ts";
    const { battle } = await import(/* @vite-ignore */ renderer);
    const { updateSettings } = await import(/* @vite-ignore */ settingsModule);
    const camera = battle.camera;
    const phaser = battle.cameras.main;
    const key = (isDown: boolean) => ({ isDown });
    const keys = Object.fromEntries(
      ["W", "A", "S", "D", "UP", "DOWN", "LEFT", "RIGHT"].map((k) => [
        k,
        key(k === "D"),
      ]),
    );
    const result: Record<string, number> = {};
    for (const speed of ["slow", "normal", "fast"]) {
      updateSettings({ panSpeed: speed });
      const before = phaser.scrollX;
      camera.pan(keys, 100);
      result[speed] = (phaser.scrollX - before) * phaser.zoom;
      phaser.scrollX = before;
    }
    updateSettings({ panSpeed: "normal" });
    return result;
  });
  for (const speed of ["slow", "normal", "fast"] as const)
    expect(moved[speed]).toBeCloseTo(100 * PAN_SPEED_FACTORS[speed], 6);
});

test("a pause toggle right after a dialog closes is not overwritten by the late close event", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  // Focus the battlefield so Space is a game key, not a button activation.
  await page
    .locator("canvas")
    .first()
    .click({ position: { x: 5, y: 5 } });
  const result = await page.evaluate(async () => {
    const sessionModule = "/src/game/session.ts";
    const dialogsModule = "/src/ui/settings-dialog.ts";
    const { view } = await import(/* @vite-ignore */ sessionModule);
    const { openPausingDialog } = await import(
      /* @vite-ignore */ dialogsModule
    );
    const before = view.paused;
    openPausingDialog("help-dialog");
    const dialog = document.getElementById("help-dialog") as HTMLDialogElement;
    let closeEventSeen = false;
    const closed = new Promise<void>((resolve) =>
      dialog.addEventListener(
        "close",
        () => {
          closeEventSeen = true;
          resolve();
        },
        { once: true },
      ),
    );
    dialog.close();
    // The queued close event has not run yet, but the state is restored.
    await Promise.resolve();
    const restoredEarly = view.paused === before && !closeEventSeen;
    (document.activeElement as HTMLElement | null)?.blur();
    const key = {
      key: " ",
      code: "Space",
      keyCode: 32,
      which: 32,
      bubbles: true,
    };
    document.body.dispatchEvent(new KeyboardEvent("keydown", key));
    document.body.dispatchEvent(new KeyboardEvent("keyup", key));
    // Wait for the queued close event itself, not a fixed delay: on a slow
    // machine it can arrive later than any chosen wait.
    await closed;
    return { before, restoredEarly, closeEventSeen };
  });
  expect(result.before).toBe(false);
  expect(result.restoredEarly).toBe(true);
  expect(result.closeEventSeen).toBe(true);
  // Space paused the match after closing, and the close event kept it.
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const sessionModule = "/src/game/session.ts";
        const { view } = await import(/* @vite-ignore */ sessionModule);
        return view.paused;
      }),
    )
    .toBe(true);
});
