import { expect, test, type Page } from "@playwright/test";

const PLAYER_HQ = 1;
const ENEMY_HQ = 6;
/** The normal ten-second deadline for readiness waits (docs/testing.md). */
const WAIT = { timeout: 10000 };
const HINT = "Press B to return to your previous view.";

/** View centre (world units), zoom, and half the visible width and height (world units). */
type View = {
  x: number;
  y: number;
  zoom: number;
  halfW: number;
  halfH: number;
};

/**
 * The world point at the centre of the battlefield and the zoom, derived
 * from where both headquarters are drawn (as in view-bookmark.spec.ts).
 */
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
        halfW: r.width / 2 / scale,
        halfH: r.height / 2 / scale,
      };
    },
    [PLAYER_HQ, ENEMY_HQ] as [number, number],
  );
}

/** Same terrain at the same zoom: centres within a quarter tile, zooms to 3 decimals. */
function sameView(a: View, b: View) {
  return (
    Math.hypot(a.x - b.x, a.y - b.y) < 250 && Math.abs(a.zoom - b.zoom) < 5e-4
  );
}

const message = (page: Page) => page.locator("#message");
const selected = (page: Page) =>
  page.evaluate(() => [...window.__BAC__!.snapshot().selected].sort());
const drawn = (page: Page) =>
  page.waitForFunction(() => window.__BAC__!.viewDrawn(), null, WAIT);

/** Whether every listed unit is drawn inside the battlefield canvas. */
const allOnScreen = (page: Page, ids: number[]) =>
  page.evaluate((list) => {
    const r = document.getElementById("game")!.getBoundingClientRect();
    return list.every((id) => {
      const p = window.__BAC__!.screenPoint(id);
      return (
        !!p &&
        p.x >= r.left &&
        p.x <= r.right &&
        p.y >= r.top &&
        p.y <= r.bottom
      );
    });
  }, ids);

/**
 * Presses keys in quick succession, dispatched from within the page with each
 * event 20 ms after the previous one, so each has its own time stamp as real
 * presses do and a press is well inside the 400 ms double-press window.
 * Native presses wait for the software-rendered page between events, which
 * can take longer than the window, so they cannot show a quick double press.
 * The events take the same Phaser keyboard path as native ones.
 */
const quickPresses = (page: Page, codes: string[]) =>
  page.evaluate((list) => {
    const pause = (ms: number) => {
      const end = performance.now() + ms;
      while (performance.now() < end) {
        // Wait without yielding, so a slow frame cannot stretch the gap.
      }
    };
    for (const code of list)
      for (const type of ["keydown", "keyup"]) {
        document.body.dispatchEvent(
          new KeyboardEvent(type, {
            code,
            key: code.replace("Digit", ""),
            bubbles: true,
          }),
        );
        pause(20);
      }
  }, codes);

/**
 * Moves the camera far from the player's base with a minimap click near the
 * enemy side, as a player would, and returns that view once it is drawn.
 */
async function goAway(page: Page): Promise<View> {
  const minimap = page.locator("#minimap");
  const box = (await minimap.boundingBox())!;
  const before = await currentView(page);
  await minimap.click({
    position: { x: box.width * 0.85, y: box.height * 0.5 },
  });
  await expect
    .poll(async () => sameView(await currentView(page), before), WAIT)
    .toBe(false);
  await drawn(page);
  return currentView(page);
}

test("pressing a group key twice centres the camera on the group, and B goes back", async ({
  page,
}) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  // Renderer boot is startup, bounded by the test deadline like the other specs.
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());

  // Save the three starting Sentinels as group 1 and the headquarters as group 2.
  const soldiers = await page.evaluate(() =>
    window
      .__BAC__!.snapshot()
      .state.entities.filter((e) => e.owner === 0 && e.kind === "soldier")
      .map((e) => e.id)
      .sort(),
  );
  expect(soldiers).toHaveLength(3);
  await page.getByRole("button", { name: "Select combat units" }).click();
  await page.keyboard.press("Shift+Digit1");
  await expect(message(page)).toHaveText("Group 1 set: 3 units.");
  await page.getByRole("button", { name: /Headquarters/ }).click();
  await page.keyboard.press("Shift+Digit2");
  await expect(message(page)).toHaveText("Group 2 set: 1 unit.");

  // One press selects the group and leaves the camera where it is.
  const away = await goAway(page);
  expect(await allOnScreen(page, soldiers)).toBe(false);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Digit1");
  await expect.poll(() => selected(page)).toEqual(soldiers);
  await expect(message(page)).toHaveText("Group 1 selected: 3 units.");
  await drawn(page);
  expect(sameView(await currentView(page), away)).toBe(true);

  // Two quick presses of different groups do not move the camera either.
  await page.keyboard.press("Escape");
  await quickPresses(page, ["Digit1", "Digit2"]);
  await expect.poll(() => selected(page)).toEqual([PLAYER_HQ]);
  await drawn(page);
  expect(sameView(await currentView(page), away)).toBe(true);

  // Two quick presses of the same group select it and centre on it.
  await page.keyboard.press("Escape");
  await quickPresses(page, ["Digit1", "Digit1"]);
  await expect.poll(() => selected(page)).toEqual(soldiers);
  await expect(message(page)).toHaveText(`Group 1 selected: 3 units. ${HINT}`);
  await expect.poll(() => allOnScreen(page, soldiers), WAIT).toBe(true);
  await drawn(page);
  expect(sameView(await currentView(page), away)).toBe(false);

  // B returns to the view the jump left.
  await page.keyboard.press("KeyB");
  await expect
    .poll(async () => sameView(await currentView(page), away), WAIT)
    .toBe(true);
  await expect(message(page)).toHaveText("Returned to your previous view.");

  // Double-clicking the group's button in the bar does the same.
  await page.keyboard.press("Escape");
  await expect.poll(() => selected(page)).toEqual([]);
  // Two quick clicks of its button, 20 ms apart, as in `quickPresses`.
  await page.evaluate(() => {
    const button = document.getElementById("control-group-1")!;
    button.click();
    const end = performance.now() + 20;
    while (performance.now() < end) {
      // Wait without yielding, as in `quickPresses`.
    }
    button.click();
  });
  await expect.poll(() => selected(page)).toEqual(soldiers);
  await expect.poll(() => allOnScreen(page, soldiers), WAIT).toBe(true);
  await drawn(page);
  expect(sameView(await currentView(page), away)).toBe(false);

  // Enter twice quickly on the focused group button does the same. The
  // battlefield's key handler sees each Enter in Phaser's next frame, after
  // the button's click: it must keep the pair rather than start it over.
  const awayKeys = await goAway(page);
  await page.keyboard.press("Escape");
  await expect.poll(() => selected(page)).toEqual([]);
  await page.evaluate(async () => {
    const button = document.getElementById("control-group-1")!;
    button.focus();
    const enter = (type: string) =>
      button.dispatchEvent(
        new KeyboardEvent(type, { key: "Enter", code: "Enter", bubbles: true }),
      );
    // An event's time stamp is the time it was made, so both clicks are made
    // here 20 ms apart, well inside the window however slow the frames below.
    const first = new MouseEvent("click", { bubbles: true });
    const end = performance.now() + 20;
    while (performance.now() < end) {
      // Wait without yielding, as in `quickPresses`.
    }
    const second = new MouseEvent("click", { bubbles: true });
    // Two frames: Phaser hands the first Enter to the battlefield's key
    // handler before the second press.
    const frames = () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
    for (const click of [first, second]) {
      enter("keydown");
      button.dispatchEvent(click);
      enter("keyup");
      if (click === first) await frames();
    }
  });
  await expect.poll(() => selected(page)).toEqual(soldiers);
  await expect.poll(() => allOnScreen(page, soldiers), WAIT).toBe(true);
  await drawn(page);
  expect(sameView(await currentView(page), awayKeys)).toBe(false);

  // While paused, a double press neither selects nor moves the camera.
  const awayAgain = await goAway(page);
  await page.keyboard.press("Escape");
  await expect.poll(() => selected(page)).toEqual([]);
  await page.getByRole("button", { name: /^Pause/ }).click();
  await quickPresses(page, ["Digit1", "Digit1"]);
  await expect.poll(() => selected(page)).toEqual([]);
  await drawn(page);
  expect(sameView(await currentView(page), awayAgain)).toBe(true);
  expect(errors).toEqual([]);
});
