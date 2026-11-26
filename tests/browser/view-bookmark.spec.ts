import { expect, test, type Page } from "@playwright/test";
import { restartFromPause } from "./match-controls";
import { wheelZoomFactor } from "../../apps/web/src/camera/wheel-zoom";

/** One wheel event's zoom factor (#500): `deltaY` > 0 zooms out. */
const wheelStep = (deltaY: number) =>
  wheelZoomFactor({ deltaX: 0, deltaY, deltaMode: 0 });

const PLAYER_HQ = 1;
const ENEMY_HQ = 6;
/** The normal ten-second deadline for readiness waits (docs/testing.md). */
const WAIT = { timeout: 10000 };
const HINT = "Press B to return to your previous view.";
const RETURNED = "Returned to your previous view.";
const NOTHING = "No view to return to. H or the Headquarters button saves one.";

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
 * independently of the camera code from where both headquarters are drawn
 * (as in camera.spec.ts).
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

const drawn = (page: Page) =>
  page.waitForFunction(() => window.__BAC__!.viewDrawn(), null, WAIT);

async function start(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  // Renderer boot is startup, bounded by the test deadline like the other specs.
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  return errors;
}

/**
 * Moves the camera to a distant spot the way a player would: a minimap click
 * near the middle of the map, then one wheel step out (asserted, then drawn).
 * Returns that view.
 */
async function goToFight(page: Page): Promise<View> {
  const map = await page.evaluate(() => window.__BAC__!.snapshot().state.map);
  const minimap = page.locator("#minimap");
  const box = (await minimap.boundingBox())!;
  const before = await currentView(page);
  await minimap.click({
    position: { x: box.width * 0.6, y: box.height * 0.4 },
  });
  await expect
    .poll(async () => sameView(await currentView(page), before), WAIT)
    .toBe(false);
  await drawn(page);
  await page.locator("#game").hover();
  const zoom = (await currentView(page)).zoom;
  await page.mouse.wheel(0, 200);
  await expect
    .poll(async () => (await currentView(page)).zoom, WAIT)
    .toBeCloseTo(zoom * wheelStep(200), 3);
  await drawn(page);
  const fight = await currentView(page);
  // A spot well away from both edges, so restoring it is never clamped.
  expect(fight.x).toBeGreaterThan(0.3 * map.width * 1000);
  expect(fight.x).toBeLessThan(0.8 * map.width * 1000);
  return fight;
}

async function pressAndSettle(
  page: Page,
  key: string,
  until: (v: View) => boolean,
) {
  const before = await currentView(page);
  await page.keyboard.press(key);
  await expect
    .poll(async () => {
      const v = await currentView(page);
      return !sameView(v, before) && until(v);
    }, WAIT)
    .toBe(true);
  await drawn(page);
}

const atHeadquarters = async (page: Page) => {
  const hq = await page.evaluate(
    (id) => window.__BAC__!.snapshot().state.entities.find((e) => e.id === id)!,
    PLAYER_HQ,
  );
  // The camera bounds can stop the centre well short of a headquarters near
  // the map edge (at 1920×1080 the view is half the map wide), so "at
  // headquarters" means it is on screen; callers also require the view moved.
  return (v: View) =>
    Math.abs(v.x - hq.x) < v.halfW && Math.abs(v.y - hq.y) < v.halfH;
};

/** Selection and every order: the return must change neither. */
const orders = (page: Page) =>
  page.evaluate(() => {
    const { state, selected } = window.__BAC__!.snapshot();
    return {
      selected,
      commands: state.commands.length,
      orders: state.entities.map((e) => [e.id, JSON.stringify(e.order)]),
    };
  });

test("B returns to the view H left, at its zoom, once, without touching orders", async ({
  page,
}) => {
  const errors = await start(page);
  const fight = await goToFight(page);
  const home = await atHeadquarters(page);
  await page.getByRole("button", { name: /^Pause/ }).click();
  const before = await orders(page);

  await pressAndSettle(page, "h", home);
  await expect(message(page)).toHaveText(HINT);

  await pressAndSettle(page, "b", (v) => sameView(v, fight));
  await expect(message(page)).toHaveText(RETURNED);
  // H selected the headquarters, like its button (#127); B leaves that
  // selection and every order as they were.
  const hqId = await page.evaluate(
    () =>
      window
        .__BAC__!.snapshot()
        .state.entities.find((e) => e.owner === 0 && e.kind === "headquarters")!
        .id,
  );
  expect(await orders(page)).toEqual({ ...before, selected: [hqId] });

  // The bookmark is used up: a second B changes nothing and says so.
  await page.keyboard.press("b");
  await expect(message(page)).toHaveText(NOTHING);
  await drawn(page);
  expect(sameView(await currentView(page), fight)).toBe(true);
  await page.getByRole("button", { name: /^Resume/ }).click();
  expect(errors).toEqual([]);
});

test("H again at headquarters, then a pan, a zoom and a minimap move keep the bookmark", async ({
  page,
}) => {
  const errors = await start(page);
  const fight = await goToFight(page);
  const home = await atHeadquarters(page);
  await pressAndSettle(page, "h", home);
  const atHome = await currentView(page);

  // A second H leaves the view where it was, so the first bookmark stays.
  await page.keyboard.press("h");
  await drawn(page);
  expect(sameView(await currentView(page), atHome)).toBe(true);

  // Looking around the base does not clear the bookmark either.
  await page.keyboard.down("s");
  await expect
    .poll(async () => sameView(await currentView(page), atHome), WAIT)
    .toBe(false);
  await page.keyboard.up("s");
  await page.locator("#game").hover();
  const zoom = (await currentView(page)).zoom;
  await page.mouse.wheel(0, -200);
  await expect
    .poll(async () => (await currentView(page)).zoom, WAIT)
    .toBeCloseTo(zoom * wheelStep(-200), 3);
  await drawn(page);
  // A minimap move elsewhere keeps it too.
  const looked = await currentView(page);
  const minimap = page.locator("#minimap");
  const box = (await minimap.boundingBox())!;
  await minimap.click({
    position: { x: box.width * 0.3, y: box.height * 0.8 },
  });
  await expect
    .poll(async () => sameView(await currentView(page), looked), WAIT)
    .toBe(false);
  await drawn(page);
  expect(sameView(await currentView(page), fight)).toBe(false);

  await pressAndSettle(page, "b", (v) => sameView(v, fight));
  await expect(message(page)).toHaveText(RETURNED);
  expect(errors).toEqual([]);
});

test("while placing a building, H and B move the camera but keep the placement instruction", async ({
  page,
}) => {
  const errors = await start(page);
  const fight = await goToFight(page);
  const home = await atHeadquarters(page);
  await page.locator("#home").click();
  await expect
    .poll(async () => {
      const v = await currentView(page);
      return !sameView(v, fight) && home(v);
    }, WAIT)
    .toBe(true);
  await drawn(page);
  await pressAndSettle(page, "b", (v) => sameView(v, fight));

  const build = page.getByRole("button", { name: /Build Turret/ });
  await build.click();
  await expect(build).toHaveAttribute("aria-pressed", "true");
  const instruction = await message(page).innerText();
  expect(instruction).toMatch(/^Choose a site for the Turret/);

  await pressAndSettle(page, "h", home);
  await expect(message(page)).toHaveText(instruction);
  await pressAndSettle(page, "b", (v) => sameView(v, fight));
  await expect(message(page)).toHaveText(instruction);
  // Placement is still armed.
  await expect(build).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  expect(errors).toEqual([]);
});

test("B clamps a saved zoom that the larger window no longer allows", async ({
  page,
}) => {
  const errors = await start(page);
  const size = page.viewportSize()!;
  // In a small window the whole-map fit is below 0.42, so the camera can
  // zoom out further than at the supported sizes.
  const wide = (await currentView(page)).halfW;
  await page.setViewportSize({ width: 900, height: 560 });
  await expect
    .poll(async () => (await currentView(page)).halfW, WAIT)
    .toBeLessThan(wide);
  await drawn(page);
  const map = await page.evaluate(() => window.__BAC__!.snapshot().state.map);
  const r = (await page.locator("#game").boundingBox())!;
  const fit = Math.min(
    r.width / (map.width * 40 + 100),
    r.height / (map.height * 40 + 60),
  );
  const limit = Math.min(0.42, fit);
  expect(limit).toBeLessThan(0.41);

  // Zoom out step by step (each step asserted) to the small window's limit.
  await page.locator("#game").hover();
  let zoom = (await currentView(page)).zoom;
  for (let steps = 0; zoom > limit + 1e-3; steps++) {
    expect(steps).toBeLessThan(25);
    const expected = Math.max(limit, zoom * wheelStep(200));
    await page.mouse.wheel(0, 200);
    await expect
      .poll(async () => (await currentView(page)).zoom, WAIT)
      .toBeCloseTo(expected, 3);
    zoom = expected;
  }
  await drawn(page);
  const minimap = page.locator("#minimap");
  const box = (await minimap.boundingBox())!;
  await minimap.click({
    position: { x: box.width * 0.7, y: box.height * 0.5 },
  });
  await drawn(page);
  const saved = await currentView(page);
  expect(saved.zoom).toBeCloseTo(limit, 3);
  await pressAndSettle(page, "h", await atHeadquarters(page));

  // Back to the supported size, where 0.42 is the zoom-out limit.
  await page.setViewportSize(size);
  await expect
    .poll(async () => (await currentView(page)).halfW, WAIT)
    .toBeGreaterThan(saved.halfW);
  await drawn(page);
  await page.keyboard.press("b");
  await expect(message(page)).toHaveText(RETURNED);
  await drawn(page);
  expect((await currentView(page)).zoom).toBeCloseTo(0.42, 3);
  expect(errors).toEqual([]);
});

test("the Headquarters button saves the view too, and restart clears it", async ({
  page,
}) => {
  const errors = await start(page);
  const fight = await goToFight(page);
  const home = await atHeadquarters(page);

  await page.locator("#home").click();
  await expect
    .poll(async () => {
      const v = await currentView(page);
      return !sameView(v, fight) && home(v);
    }, WAIT)
    .toBe(true);
  await drawn(page);
  await expect(message(page)).toHaveText(HINT);
  const selected = (await orders(page)).selected;
  expect(selected).toEqual([PLAYER_HQ]);

  await pressAndSettle(page, "b", (v) => sameView(v, fight));
  // B leaves the selection the button made.
  expect((await orders(page)).selected).toEqual(selected);

  // Save a view again (B brought the camera back to the fight), then restart:
  // the new match has nothing to return to.
  await pressAndSettle(page, "h", home);
  await expect(message(page)).toHaveText(HINT);
  await page.getByRole("button", { name: /^Pause/ }).click();
  await restartFromPause(page);
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  await drawn(page);
  const fresh = await currentView(page);
  await page.keyboard.press("b");
  await expect(message(page)).toHaveText(NOTHING);
  await drawn(page);
  expect(sameView(await currentView(page), fresh)).toBe(true);
  expect(errors).toEqual([]);
});

const KEYS = {
  H: { key: "h", code: "KeyH", keyCode: 72 },
  B: { key: "b", code: "KeyB", keyCode: 66 },
  Q: { key: "q", code: "KeyQ", keyCode: 81 },
} as const;

/**
 * Presses each key (down then up) synchronously in one task, so no frame runs
 * between them, and returns the status line after every event. Phaser
 * re-processes its queued key events when another one arrives, so a handler
 * can see the same press again (the method of keyboard-delivery.spec.ts).
 */
function pressWithinOneFrame(page: Page, keys: (keyof typeof KEYS)[]) {
  const events = keys.flatMap((name) =>
    (["keydown", "keyup"] as const).map((type) => ({ type, ...KEYS[name] })),
  );
  return page.evaluate(async (events) => {
    const session = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ session);
    (document.activeElement as HTMLElement | null)?.blur();
    const messages: string[] = [];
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
      messages.push(view.message);
    }
    return messages;
  }, events);
}

test("a replayed H press does not undo B's return when keys share a frame", async ({
  page,
}) => {
  const errors = await start(page);
  const fight = await goToFight(page);

  // H saves the fight and B returns to it; B's release and Q replay the
  // queued H, which must not jump home and save a new bookmark.
  expect(await pressWithinOneFrame(page, ["H", "B", "Q"])).toEqual([
    HINT,
    HINT,
    RETURNED,
    RETURNED,
    RETURNED,
    RETURNED,
  ]);
  await drawn(page);
  expect(sameView(await currentView(page), fight)).toBe(true);

  // The bookmark stays used up.
  await page.keyboard.press("b");
  await expect(message(page)).toHaveText(NOTHING);
  await drawn(page);
  expect(sameView(await currentView(page), fight)).toBe(true);
  expect(errors).toEqual([]);
});

test("while H is held, its repeats leave the camera and the bookmark alone", async ({
  page,
}) => {
  const errors = await start(page);
  const fight = await goToFight(page);
  const home = await atHeadquarters(page);
  const before = await currentView(page);
  await page.keyboard.down("h");
  await expect
    .poll(async () => {
      const v = await currentView(page);
      return !sameView(v, before) && home(v);
    }, WAIT)
    .toBe(true);
  await drawn(page);
  await expect(message(page)).toHaveText(HINT);

  // Still holding H, look elsewhere with the minimap.
  const atHome = await currentView(page);
  const minimap = page.locator("#minimap");
  const box = (await minimap.boundingBox())!;
  await minimap.click({
    position: { x: box.width * 0.3, y: box.height * 0.8 },
  });
  await expect
    .poll(async () => sameView(await currentView(page), atHome), WAIT)
    .toBe(false);
  await drawn(page);
  const elsewhere = await currentView(page);

  // Playwright sends a second down of a held key as a repeat, as the OS does.
  // Phaser's H Key hides it today; the handler's own check keeps that if not.
  await page.keyboard.down("h");
  await page.keyboard.up("h");
  await drawn(page);
  expect(sameView(await currentView(page), elsewhere)).toBe(true);

  await pressAndSettle(page, "b", (v) => sameView(v, fight));
  await expect(message(page)).toHaveText(RETURNED);
  expect(errors).toEqual([]);
});

test("Ctrl, Alt and Cmd + B leave the bookmark for a plain B", async ({
  page,
}) => {
  const errors = await start(page);
  const fight = await goToFight(page);
  await pressAndSettle(page, "h", await atHeadquarters(page));
  await expect(message(page)).toHaveText(HINT);
  const atHome = await currentView(page);

  for (const chord of ["Control+b", "Alt+b", "Meta+b"]) {
    await page.keyboard.press(chord);
    await drawn(page);
    expect(sameView(await currentView(page), atHome)).toBe(true);
    await expect(message(page)).toHaveText(HINT);
  }

  await pressAndSettle(page, "b", (v) => sameView(v, fight));
  await expect(message(page)).toHaveText(RETURNED);
  expect(errors).toEqual([]);
});

test("after a resize, B returns to the same terrain within the new bounds", async ({
  page,
}) => {
  const errors = await start(page);
  const fight = await goToFight(page);
  const home = await atHeadquarters(page);
  await pressAndSettle(page, "h", home);

  const size = page.viewportSize()!;
  const wide = (await currentView(page)).halfW;
  await page.setViewportSize({
    width: size.width - 240,
    height: size.height - 120,
  });
  // Wait for the camera itself to take the new size (Phaser applies a resize
  // on a later frame and re-centres the view then), not just the page layout.
  await expect
    .poll(async () => (await currentView(page)).halfW, WAIT)
    .toBeLessThan(wide - 1000);
  await drawn(page);

  await pressAndSettle(page, "b", (v) => sameView(v, fight));
  await page.setViewportSize(size);
  expect(errors).toEqual([]);
});
