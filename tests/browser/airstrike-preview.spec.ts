import { expect, test, type Page } from "@playwright/test";
import { wheelZoomFactor } from "../../apps/web/src/camera/wheel-zoom";

/** One wheel event's zoom factor (#500): `deltaY` > 0 zooms out. */
const wheelStep = (deltaY: number) =>
  wheelZoomFactor({ deltaX: 0, deltaY, deltaMode: 0 });

const PLAYER_HQ = 1;
const ENEMY_HQ = 6;
const TILE = 1000;
/** Simulation units to screen pixels at zoom 1 (40 px per 1000-unit tile). */
const WORLD_TO_SCREEN = 0.04;
/** The normal ten-second deadline for readiness waits (docs/testing.md). */
const WAIT = { timeout: 10000 };

/**
 * Per-scenario deadline. Each scenario boots the WebGL renderer, which alone
 * took 4.5-5.3 s at 1920×1080 on one CPU of the dev container, and the capture
 * scenario reads back three screenshots (6.6 s there). Over three repeats on
 * one CPU the slowest scenario took 16.4 s; the maintainer's isolated pipeline
 * ran the old spec about 1.8 times slower than one CPU here, which leaves too
 * little of the previous 30 s default. The maintainer-doubled scenario
 * deadline is now 120 s.
 */
test.describe.configure({ timeout: 120000 });

type Point = { x: number; y: number };
type Tile = { tileX: number; tileY: number };

/**
 * The camera transform, derived independently of the preview from where both
 * headquarters are drawn (as in camera.spec.ts).
 */
async function cameraTransform(page: Page) {
  return page.evaluate(
    ([a, b]: [number, number]) => {
      const bac = window.__BAC__!;
      const entities = bac.snapshot().state.entities;
      const wa = entities.find((e) => e.id === a)!,
        wb = entities.find((e) => e.id === b)!;
      const sa = bac.screenPoint(a)!,
        sb = bac.screenPoint(b)!;
      const zoom =
        Math.hypot(sb.x - sa.x, sb.y - sa.y) /
        (Math.hypot(wb.x - wa.x, wb.y - wa.y) * 0.04);
      return { zoom, origin: sa, originWorld: { x: wa.x, y: wa.y } };
    },
    [PLAYER_HQ, ENEMY_HQ] as [number, number],
  );
}

async function tileUnder(page: Page, screen: Point): Promise<Tile> {
  const t = await cameraTransform(page);
  const scale = WORLD_TO_SCREEN * t.zoom;
  return {
    tileX: Math.floor(
      (t.originWorld.x + (screen.x - t.origin.x) / scale) / TILE,
    ),
    tileY: Math.floor(
      (t.originWorld.y + (screen.y - t.origin.y) / scale) / TILE,
    ),
  };
}

async function screenOfTile(page: Page, tile: Tile): Promise<Point> {
  const t = await cameraTransform(page);
  const scale = WORLD_TO_SCREEN * t.zoom;
  return {
    x: t.origin.x + ((tile.tileX + 0.5) * TILE - t.originWorld.x) * scale,
    y: t.origin.y + ((tile.tileY + 0.5) * TILE - t.originWorld.y) * scale,
  };
}

const aim = (page: Page) => page.evaluate(() => window.__BAC__!.airstrikeAim());

/** Credits the player has spent: income cannot change this, purchases can. */
const spent = (page: Page) =>
  page.evaluate(() => {
    const p = window.__BAC__!.snapshot().state.players[0];
    return p.gathered - p.credits;
  });

const run = (center: Tile, columns: number[]) =>
  columns.map((tileX) => ({ tileX, tileY: center.tileY }));
const around = (center: Tile) =>
  run(center, [center.tileX - 1, center.tileX, center.tileX + 1]);

async function drawnSettled(page: Page) {
  await page.waitForFunction(() => window.__BAC__!.viewDrawn(), null, WAIT);
}

async function startAiming(page: Page, errors: string[]) {
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  // Booting the WebGL renderer is startup, not an assertion: like the other
  // specs (smoke, sell, airstrike), wait for it within the test's own
  // deadline. Under software WebGL at 1920×1080 it can take longer than the
  // ten-second assertion deadline, which every wait after startup keeps.
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  const abilities = page.getByRole("button", {
    name: "Abilities",
    exact: true,
  });
  if ((await abilities.getAttribute("aria-expanded")) !== "true")
    await abilities.click();
  await expect(abilities).toHaveAttribute("aria-expanded", "true");
  const airstrike = page.getByRole("button", { name: /^Airstrike/ });
  await expect(airstrike).toBeEnabled();
  // Nothing is outlined before aiming starts.
  await page.mouse.move(hq.x + 120, hq.y - 80);
  await drawnSettled(page);
  expect(await aim(page)).toEqual([]);
  await airstrike.click();
  await expect(airstrike).toHaveAttribute("aria-pressed", "true");
  return { airstrike, hq, pointer: { x: hq.x + 160, y: hq.y - 80 } };
}

/**
 * While the camera pans, compares the outline drawn in each frame with the
 * tile under the cursor in that same frame. The rAF callback runs after
 * Phaser's step, so both describe the frame just drawn: the headquarters'
 * screen points come from that frame's camera view. Sampling stops once the
 * cursor has crossed `tiles` different tiles, or after `maxFrames` frames, so
 * slow software-rendered frames do not stretch the scenario.
 */
async function sampleWhilePanning(
  page: Page,
  pointer: Point,
  tiles: number,
  maxFrames: number,
) {
  return page.evaluate(
    async ([px, wanted, count]) => {
      const bac = window.__BAC__!;
      const s = bac.snapshot().state;
      const a = s.entities.find((e) => e.id === 1)!,
        b = s.entities.find((e) => e.id === 6)!;
      const samples: { drawn: number | null; under: number }[] = [];
      for (let i = 0; i < count; i++) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const sa = bac.screenPoint(1)!,
          sb = bac.screenPoint(6)!;
        const scale =
          Math.hypot(sb.x - sa.x, sb.y - sa.y) /
          Math.hypot(b.x - a.x, b.y - a.y);
        const outline = bac.airstrikeAim();
        samples.push({
          drawn: outline.length === 3 ? outline[1]!.tileX : null,
          under: Math.floor((a.x + (px - sa.x) / scale) / 1000),
        });
        if (new Set(samples.map((s) => s.under)).size >= wanted) break;
      }
      return samples;
    },
    [pointer.x, tiles, maxFrames] as [number, number, number],
  );
}

/** Camera zoom-out limit (`fitZoom` in BattlefieldCamera.ts): entire map fits with margin. */
async function minZoom(page: Page) {
  return page.evaluate(() => {
    const rect = document.getElementById("game")!.getBoundingClientRect();
    const { width, height } = window.__BAC__!.snapshot().state.map;
    return Math.min(
      rect.width / (width * 40 + 24),
      rect.height / (height * 40 + 24),
    );
  });
}

/**
 * Zooms out with native wheel steps until the camera's fit-to-map zoom limit,
 * one step at a time: each step must reach the exact expected zoom (the wheel factor times
 * the previous one, clamped to the limit) before the next is sent, and no step
 * is sent once the limit is reached.
 */
async function zoomOutToLimit(page: Page) {
  await page.locator("#game").hover();
  const limit = await minZoom(page);
  let zoom = (await cameraTransform(page)).zoom;
  let steps = 0;
  while (zoom > limit + 1e-3) {
    expect(steps++, "wheel steps to the zoom-out limit").toBeLessThan(20);
    const expected = Math.max(limit, zoom * wheelStep(200));
    await page.mouse.wheel(0, 200);
    await expect
      .poll(async () => (await cameraTransform(page)).zoom, WAIT)
      .toBeCloseTo(expected, 3);
    zoom = expected;
  }
  await drawnSettled(page);
  return steps;
}

/**
 * Pauses, lets the queued strike execute, and flies it to the end with exact
 * ticks. Returns the purchase count and the tiles its missiles hit.
 */
async function resolveStrike(page: Page) {
  await page.getByRole("button", { name: /^Pause/ }).click();
  const result = await page.evaluate(() => {
    const game = window.__BAC__!;
    game.advance(1);
    const start = game.snapshot().state;
    const tiles: { tileX: number; tileY: number }[] = [];
    let steps = 0;
    // A flight lasts (width + 3) * 6 ticks plus the fall; 2,000 is a hard ceiling.
    while (game.snapshot().state.airstrikes.length && steps < 2000) {
      steps += game.advance(1).advanced;
      const s = game.snapshot().state;
      for (const e of s.events.filter(
        (e) => e.type === "airstrike-impact" && e.tick === s.tick - 1,
      ))
        tiles.push({
          tileX: Math.floor(e.to.x / 1000),
          tileY: Math.floor(e.to.y / 1000),
        });
      if (s.outcome !== "playing") break;
    }
    const p = start.players[0];
    return {
      flights: start.airstrikes.length,
      spent: p.gathered - p.credits,
      finished: game.snapshot().state.airstrikes.length === 0,
      tiles: tiles.sort((x, y) => x.tileX - y.tileX),
    };
  });
  await page.getByRole("button", { name: /^Resume/ }).click();
  return result;
}

test("outlines the run under the pointer in every frame of a pan and after a wheel step, and the strike hits exactly the outline", async ({
  page,
}) => {
  const errors: string[] = [];
  const { airstrike, pointer } = await startAiming(page, errors);
  const before = await spent(page);
  await page.mouse.move(pointer.x, pointer.y);
  await drawnSettled(page);
  const first = await tileUnder(page, pointer);
  await expect.poll(() => aim(page)).toEqual(around(first));

  // Hold D without moving the mouse: in every drawn frame the outline is under
  // the cursor, until the cursor has crossed three tiles.
  await page.keyboard.down("d");
  const samples = await sampleWhilePanning(page, pointer, 3, 40);
  await page.keyboard.up("d");
  const aimed = samples.filter((s) => s.drawn !== null);
  expect(new Set(aimed.map((s) => s.under)).size).toBeGreaterThan(1);
  expect(aimed.filter((s) => s.drawn !== s.under)).toEqual([]);
  await drawnSettled(page);
  const panned = await tileUnder(page, pointer);
  expect(panned.tileX).toBeGreaterThan(first.tileX);
  await expect.poll(() => aim(page)).toEqual(around(panned));

  // One wheel step out without moving the mouse: the zoom applies first, then the outline follows.
  const zoomBefore = (await cameraTransform(page)).zoom;
  await page.mouse.wheel(0, 200);
  await expect
    .poll(async () => (await cameraTransform(page)).zoom / zoomBefore, WAIT)
    .toBeCloseTo(wheelStep(200), 3);
  await drawnSettled(page);
  const zoomed = await tileUnder(page, pointer);
  await expect.poll(() => aim(page)).toEqual(around(zoomed));
  expect(await spent(page)).toBe(before);

  // Confirm in the interior: one purchase, and the missiles land on the outline.
  const interior = await aim(page);
  await page.mouse.click(pointer.x, pointer.y);
  await expect(airstrike).toBeDisabled();
  await expect.poll(() => aim(page)).toEqual([]);
  const inner = await resolveStrike(page);
  expect(inner).toMatchObject({
    flights: 1,
    spent: before + 150,
    finished: true,
  });
  expect(inner.tiles).toEqual(interior);
  expect(errors).toEqual([]);
});

test("at the whole-map zoom the outline shows only the in-bounds tiles at both edges, and each strike hits exactly them", async ({
  page,
}) => {
  const errors: string[] = [];
  const { airstrike, pointer } = await startAiming(page, errors);
  const before = await spent(page);
  // The row the pointer starts on, away from both headquarters.
  const row = (await tileUnder(page, pointer)).tileY;
  expect(await zoomOutToLimit(page)).toBeGreaterThan(0);
  const width = await page.evaluate(
    () => window.__BAC__!.snapshot().state.map.width,
  );

  // The east edge: two columns, one purchase.
  const east = { tileX: width - 1, tileY: row };
  const eastScreen = await screenOfTile(page, east);
  await page.mouse.move(eastScreen.x, eastScreen.y);
  await drawnSettled(page);
  expect(await tileUnder(page, eastScreen)).toEqual(east);
  await expect.poll(() => aim(page)).toEqual(run(east, [width - 2, width - 1]));
  await page.mouse.click(eastScreen.x, eastScreen.y);
  await expect.poll(() => aim(page)).toEqual([]);
  const outer = await resolveStrike(page);
  expect(outer).toMatchObject({
    flights: 1,
    spent: before + 150,
    finished: true,
  });
  expect(outer.tiles).toEqual(run(east, [width - 2, width - 1]));

  // The west edge with the starting credits that remain (360 - 150).
  await expect(airstrike).toBeEnabled();
  await airstrike.click();
  const west = { tileX: 0, tileY: row };
  const westScreen = await screenOfTile(page, west);
  await page.mouse.move(westScreen.x, westScreen.y);
  await drawnSettled(page);
  expect(await tileUnder(page, westScreen)).toEqual(west);
  await expect.poll(() => aim(page)).toEqual(run(west, [0, 1]));
  await page.mouse.click(westScreen.x, westScreen.y);
  await expect.poll(() => aim(page)).toEqual([]);
  const third = await resolveStrike(page);
  expect(third).toMatchObject({
    flights: 1,
    spent: before + 300,
    finished: true,
  });
  expect(third.tiles).toEqual(run(west, [0, 1]));
  expect(errors).toEqual([]);
});

test("the outline is visibly drawn, is free, and clears on Escape, right click, another targeting mode and leaving the battlefield", async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  const { airstrike, pointer } = await startAiming(page, errors);
  const before = await page.evaluate(() => window.__BAC__!.snapshot().state);

  // While paused, measure background rendering variation with two captures
  // of the same outline. Compare that baseline with removing the outline.
  await page.mouse.move(pointer.x, pointer.y);
  await expect.poll(async () => (await aim(page)).length).toBe(3);
  await page.getByRole("button", { name: /^Pause/ }).click();
  // The pause banner is revealed by the 100 ms UI timer: wait for it, so the
  // HTML is final before the first capture.
  const banner = page.locator("#paused-banner");
  await expect(banner).toBeVisible();
  // Aim three tiles left of the centred pause card, so the capture shows only
  // the battlefield (aiming survives the pause; the pointer still drives it).
  const card = (await banner.boundingBox())!;
  const game = (await page.locator("#game").boundingBox())!;
  const tilePx = 40 * (await cameraTransform(page)).zoom;
  const clear = { x: card.x - 3 * tilePx, y: card.y + card.height / 2 };
  expect(clear.x - 3 * tilePx).toBeGreaterThan(game.x);
  await page.mouse.move(clear.x, clear.y);
  await expect.poll(async () => (await aim(page)).length).toBe(3);
  await drawnSettled(page);
  const tiles = await aim(page);
  const left = await screenOfTile(page, tiles[0]!);
  const right = await screenOfTile(page, tiles[2]!);
  const half = (right.x - left.x) / 4;
  const clip = {
    x: left.x - 2 * half,
    y: left.y - 2 * half,
    width: right.x - left.x + 4 * half,
    height: 4 * half,
  };
  // The capture must show only the battlefield, not the centred pause card.
  expect(
    clip.x + clip.width <= card.x ||
      card.x + card.width <= clip.x ||
      clip.y + clip.height <= card.y ||
      card.y + card.height <= clip.y,
  ).toBe(true);
  // No side effects: while paused no tick runs, so hovering across the map and
  // cancelling must leave the whole game state, randomness included, unchanged.
  const pausedBefore = await page.evaluate(() =>
    JSON.stringify(window.__BAC__!.snapshot().state),
  );
  const outlinedA = await page.screenshot({ clip });
  const outlinedB = await page.screenshot({ clip });
  for (const dx of [-2, 2, 0]) {
    await page.mouse.move(clear.x + dx * tilePx, clear.y);
    await expect.poll(async () => (await aim(page)).length).toBe(3);
  }
  await page.keyboard.press("Escape");
  await expect(airstrike).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => aim(page)).toEqual([]);
  await drawnSettled(page);
  const plain = await page.screenshot({ clip });
  expect(
    await page.evaluate(() => JSON.stringify(window.__BAC__!.snapshot().state)),
  ).toBe(pausedBefore);
  await testInfo.attach("outlined", {
    body: outlinedA,
    contentType: "image/png",
  });
  await testInfo.attach("plain", { body: plain, contentType: "image/png" });
  const { variation, outlineChange } = await page.evaluate(
    async (screenshots) => {
      const pixels = await Promise.all(
        screenshots.map(async (png) => {
          const response = await fetch(`data:image/png;base64,${png}`);
          const bitmap = await createImageBitmap(await response.blob());
          const canvas = document.createElement("canvas");
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
          const context = canvas.getContext("2d")!;
          context.drawImage(bitmap, 0, 0);
          bitmap.close();
          return context.getImageData(0, 0, canvas.width, canvas.height).data;
        }),
      );
      const [a, b, without] = pixels;
      function changed(first: Uint8ClampedArray, second: Uint8ClampedArray) {
        let count = 0;
        for (let i = 0; i < first.length; i += 4)
          if (
            [0, 1, 2].some(
              (channel) =>
                Math.abs(first[i + channel]! - second[i + channel]!) > 16,
            )
          )
            count++;
        return count;
      }
      return {
        variation: changed(a!, b!),
        outlineChange: Math.min(changed(a!, without!), changed(b!, without!)),
      };
    },
    [outlinedA, outlinedB, plain].map((png) => png.toString("base64")),
  );
  expect(
    outlineChange,
    "removing the outline visibly changes the tiles",
  ).toBeGreaterThan(Math.max(20, 2 * variation));
  await page.getByRole("button", { name: /^Resume/ }).click();

  // Right click cancels.
  await airstrike.click();
  await page.mouse.move(pointer.x, pointer.y);
  await expect.poll(async () => (await aim(page)).length).toBe(3);
  await page.mouse.click(pointer.x, pointer.y, { button: "right" });
  await expect(airstrike).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => aim(page)).toEqual([]);

  // Starting a building placement ends airstrike aiming and its outline.
  await airstrike.click();
  await page.mouse.move(pointer.x, pointer.y);
  await expect.poll(async () => (await aim(page)).length).toBe(3);
  await page.getByRole("button", { name: "Buildings", exact: true }).click();
  await page.getByRole("button", { name: /Build Turret/ }).click();
  await page.getByRole("button", { name: "Abilities", exact: true }).click();
  await expect(airstrike).toHaveAttribute("aria-pressed", "false");
  await page.mouse.move(pointer.x, pointer.y);
  await drawnSettled(page);
  await expect.poll(() => aim(page)).toEqual([]);
  await page.keyboard.press("Escape");

  // Leaving the battlefield for the command panel hides the outline but keeps aiming.
  await airstrike.click();
  await page.mouse.move(pointer.x, pointer.y);
  await expect.poll(async () => (await aim(page)).length).toBe(3);
  const box = (await airstrike.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect.poll(() => aim(page)).toEqual([]);
  await expect(airstrike).toHaveAttribute("aria-pressed", "true");
  await page.mouse.move(pointer.x, pointer.y);
  await expect.poll(async () => (await aim(page)).length).toBe(3);
  await page.keyboard.press("Escape");

  const after = await page.evaluate(() => window.__BAC__!.snapshot().state);
  expect(after.airstrikes).toEqual([]);
  expect(after.commands.filter((c) => c.type === "airstrike")).toEqual([]);
  expect(after.players[0].gathered - after.players[0].credits).toBe(
    before.players[0].gathered - before.players[0].credits,
  );
  expect(errors).toEqual([]);
});

test("marks three scattered targets, cancels for free, then schedules those exact tiles", async ({
  page,
}, info) => {
  const errors: string[] = [];
  const { hq } = await startAiming(page, errors);
  await page.keyboard.press("Escape");
  const center = await tileUnder(page, hq);
  const targets = [
    { tileX: center.tileX + 2, tileY: center.tileY - 2 },
    { tileX: center.tileX + 4, tileY: center.tileY },
    { tileX: center.tileX + 2, tileY: center.tileY + 2 },
  ];
  const button = page.getByRole("button", { name: /^Scattered Airstrike/ });
  const abilities = page.locator("#production-group-body-abilities");
  const confirm = abilities.getByRole("button", { name: "Confirm strike" });
  const initial = await spent(page);
  const clickTile = async (tile: Tile) => {
    const { x, y } = await screenOfTile(page, tile);
    await page.mouse.click(x, y);
  };

  await button.click();
  await clickTile(targets[0]!);
  await clickTile(targets[0]!);
  await expect(
    abilities.getByText("1/3 targets", { exact: true }),
  ).toBeVisible();
  await expect(confirm).toBeDisabled();
  await abilities.getByRole("button", { name: "Cancel targeting" }).click();
  await expect(confirm).toBeHidden();
  await expect.poll(() => aim(page)).toEqual([]);
  expect(await spent(page)).toBe(initial);

  await button.click();
  for (const tile of targets) await clickTile(tile);
  await expect(
    abilities.getByText("3/3 targets", { exact: true }),
  ).toBeVisible();
  await expect.poll(() => aim(page)).toEqual(targets);
  await page.screenshot({ path: info.outputPath("scattered-targets.png") });
  await confirm.click();
  await expect.poll(() => spent(page)).toBe(initial + 225);
  await expect
    .poll(() =>
      page.evaluate(
        () => window.__BAC__!.snapshot().state.airstrikes[0]?.targets,
      ),
    )
    .toEqual(targets);
  expect(errors).toEqual([]);
});
