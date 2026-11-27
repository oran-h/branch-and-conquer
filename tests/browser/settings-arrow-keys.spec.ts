import { expect, test, type Page } from "@playwright/test";

/**
 * Issue #281: the arrow keys belong to a focused form control in Settings
 * (radio group, Volume slider), and to the camera only when focus is on the
 * battlefield. Every key here is a native keyboard event.
 */

const WAIT = { timeout: 10000 };
const PLAYER_HQ = 1;
const ENEMY_HQ = 6;

/** View centre (world units) and zoom, derived from where both headquarters are drawn (as in view-bookmark.spec.ts). */
type View = { x: number; y: number; zoom: number };

async function currentView(page: Page): Promise<View> {
  return page.evaluate(
    ([a, b]: [number, number]) => {
      const bac = window.__BAC__!;
      const entities = bac.snapshot().state.entities;
      const wa = entities.find((e) => e.id === a)!,
        wb = entities.find((e) => e.id === b)!;
      const sa = bac.screenPoint(a)!,
        sb = bac.screenPoint(b)!;
      const scale =
        Math.hypot(sb.x - sa.x, sb.y - sa.y) /
        Math.hypot(wb.x - wa.x, wb.y - wa.y);
      const r = document.getElementById("game")!.getBoundingClientRect();
      return {
        x: wa.x + (r.left + r.width / 2 - sa.x) / scale,
        y: wa.y + (r.top + r.height / 2 - sa.y) / scale,
        zoom: scale / 0.04,
      };
    },
    [PLAYER_HQ, ENEMY_HQ] as [number, number],
  );
}

const drawn = (page: Page) =>
  page.waitForFunction(() => window.__BAC__!.viewDrawn(), null, WAIT);

/** Page and sidebar scroll offsets; arrow keys must never change them. */
const scrollOffsets = (page: Page) =>
  page.evaluate(() => ({
    windowX: window.scrollX,
    windowY: window.scrollY,
    sidebar: document.querySelector<HTMLElement>(".sidebar")!.scrollTop,
  }));

const storedSettings = (page: Page) =>
  page.evaluate(
    () =>
      JSON.parse(localStorage.getItem("bac-settings") ?? "{}") as {
        panSpeed?: string;
        volume?: number;
      },
  );

/** Holds a key down with four auto-repeats about 100 ms apart, then releases it. */
async function holdKey(page: Page, key: string) {
  await page.keyboard.down(key);
  for (let repeat = 0; repeat < 4; repeat++) {
    await page.waitForTimeout(100);
    await page.keyboard.down(key);
  }
  await page.keyboard.up(key);
}

async function startMatch(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  await drawn(page);
  return errors;
}

/** Pauses the running match and opens Settings from the pause banner. */
async function openSettings(page: Page) {
  const pause = page.getByRole("button", { name: /^Pause/ });
  if (await pause.isVisible()) await pause.click();
  await page.locator("#pause-settings").click();
  await expect(page.locator("#settings-dialog")).toBeVisible();
}

const closeSettings = (page: Page) =>
  page.getByRole("button", { name: /^Done/ }).click();

const panRadio = (page: Page, name: string) =>
  page
    .getByRole("group", { name: "Camera pan speed" })
    .getByRole("radio", { name, exact: true });

/** Gives keyboard focus to the battlefield the way a player does: a click on open ground. */
async function focusBattlefield(page: Page) {
  const field = (await page.locator("#game canvas").boundingBox())!;
  await page.mouse.click(field.x + field.width * 0.5, field.y + 40);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const active = document.activeElement;
        return (
          !active || active === document.body || active.tagName === "CANVAS"
        );
      }),
    )
    .toBe(true);
}

test("arrow keys move the Camera pan speed radio group and save the setting", async ({
  page,
}) => {
  const errors = await startMatch(page);
  await openSettings(page);
  const slow = panRadio(page, "Slow");
  const normal = panRadio(page, "Normal");
  const fast = panRadio(page, "Fast");
  await normal.click();
  await expect(normal).toBeChecked();
  await expect(normal).toBeFocused();

  // Each press moves the checked option and stores it immediately.
  const steps: [string, typeof slow, string][] = [
    ["ArrowRight", fast, "fast"],
    ["ArrowLeft", normal, "normal"],
    ["ArrowDown", fast, "fast"],
    ["ArrowUp", normal, "normal"],
    ["ArrowLeft", slow, "slow"],
  ];
  for (const [key, radio, speed] of steps) {
    await page.keyboard.press(key);
    await expect(radio).toBeChecked();
    await expect(radio).toBeFocused();
    expect((await storedSettings(page)).panSpeed).toBe(speed);
  }

  // The saved choice survives closing and reopening the dialog.
  await closeSettings(page);
  await expect(page.locator("#settings-dialog")).toBeHidden();
  await openSettings(page);
  await expect(slow).toBeChecked();
  expect(errors).toEqual([]);
});

test("arrow keys step the Volume slider and update the shown value", async ({
  page,
}) => {
  const errors = await startMatch(page);
  await openSettings(page);
  const volume = page.locator("#setting-volume");
  const shown = page.locator("#setting-volume-value");
  await expect(volume).toBeEnabled();
  await expect(volume).toHaveValue("100");
  // Start inside the range so both arrow directions can change the value.
  await volume.fill("80");
  await expect(volume).toHaveValue("80");
  await volume.focus();
  await expect(volume).toBeFocused();

  await page.keyboard.press("ArrowRight");
  await expect(volume).toHaveValue("85");
  await expect(shown).toHaveText("85%");
  expect((await storedSettings(page)).volume).toBe(85);

  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowDown");
  await expect(volume).toHaveValue("75");
  await expect(shown).toHaveText("75%");
  expect((await storedSettings(page)).volume).toBe(75);
  expect(errors).toEqual([]);
});

test("arrow keys in the open Settings dialog do not move the camera", async ({
  page,
}) => {
  const errors = await startMatch(page);
  await openSettings(page);
  await panRadio(page, "Normal").click();
  await drawn(page);
  const before = await currentView(page);
  const scroll = await scrollOffsets(page);

  for (const key of ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"])
    await holdKey(page, key);
  await drawn(page);
  expect(await currentView(page)).toEqual(before);

  // Nothing held in the dialog carries over into the resumed match.
  await closeSettings(page);
  await page.getByRole("button", { name: /^Resume/ }).click();
  await page.waitForTimeout(300);
  await drawn(page);
  const after = await currentView(page);
  expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(1);
  expect(after.zoom).toBeCloseTo(before.zoom, 5);
  expect(await scrollOffsets(page)).toEqual(scroll);
  expect(errors).toEqual([]);
});

test("holding ArrowRight on the battlefield pans the camera without scrolling the page", async ({
  page,
}) => {
  const errors = await startMatch(page);
  await focusBattlefield(page);
  await drawn(page);
  const before = await currentView(page);
  const scroll = await scrollOffsets(page);

  await page.keyboard.down("ArrowRight");
  await expect
    .poll(async () => (await currentView(page)).x - before.x, WAIT)
    .toBeGreaterThan(500);
  await page.keyboard.up("ArrowRight");
  await drawn(page);
  const after = await currentView(page);
  expect(after.x).toBeGreaterThan(before.x);
  expect(Math.abs(after.y - before.y)).toBeLessThan(1);

  // Scrolling would start after the key event, so wait before concluding.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowUp");
  await page.waitForTimeout(300);
  expect(await scrollOffsets(page)).toEqual(scroll);
  expect(errors).toEqual([]);
});

test("WASD still pans the camera with focus on the battlefield", async ({
  page,
}) => {
  const errors = await startMatch(page);
  await focusBattlefield(page);
  await drawn(page);
  const before = await currentView(page);

  await page.keyboard.down("d");
  await expect
    .poll(async () => (await currentView(page)).x - before.x, WAIT)
    .toBeGreaterThan(500);
  await page.keyboard.up("d");
  await drawn(page);
  expect(errors).toEqual([]);
});
