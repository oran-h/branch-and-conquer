import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import {
  aircraftColumn,
  airstrikeDrops,
  airstrikeDuration,
} from "../../packages/content/src/airstrikes";
import { ironDomeDefinition } from "../../packages/content/src/units/iron-dome";

type ScreenPoint = { x: number; y: number };

/**
 * Sites near the blue headquarters (tile 8, 37) on the 72×48 map: the dome,
 * and an enemy strike centred just east of it on the same row, so the plane
 * flies in along that row from the far side of the map.
 */
const DOME_TILE = { x: 12, y: 33 };
const STRIKE_TILE = { x: 14, y: 33 };
/** An enemy strike whose plane is first in range of the dome after it has released a missile. */
const LATE_STRIKE_TILE = { x: 18, y: 33 };
const MAP_WIDTH = 72;
/** Ticks for a whole enemy pass (the map width plus three columns, six ticks each) with headroom. */
const PASS_TICKS = 600;

/**
 * The first age at which an enemy plane (player 1, flying east to west) is in
 * range of the dome, found by walking it along its row; and the missiles it
 * had released by then. Computed here from the content functions, so the
 * expected result does not come from the code under test.
 */
function lateInterception(strike: { x: number; y: number }) {
  const drops = airstrikeDrops(
    {
      owner: 1,
      headquartersId: 0,
      tileX: strike.x,
      tileY: strike.y,
      startTick: 0,
    },
    MAP_WIDTH,
  );
  let engaged = -1;
  for (let age = 1; age <= airstrikeDuration(MAP_WIDTH) && engaged < 0; age++) {
    const x = aircraftColumn(1, MAP_WIDTH, age) * 1000;
    if (x < 0 || x >= MAP_WIDTH * 1000) continue;
    if (Math.abs((DOME_TILE.x + 0.5) * 1000 - x) <= ironDomeDefinition.range)
      engaged = age;
  }
  return {
    drops,
    engaged,
    released: drops.filter((d) => d.releaseAge < engaged),
  };
}

/** The simulation module, served by the dev server, for staging enemy actions. */
const simulation = `/@fs/${resolve("packages/simulation/src/index.ts").replaceAll("\\", "/")}`;

/**
 * Screen position of a world point. The blue headquarters (id 1) and a second
 * entity give the camera's offset and its uniform zoom.
 */
async function worldPoint(
  page: Page,
  x: number,
  y: number,
): Promise<ScreenPoint> {
  return page.evaluate(
    ([wx, wy]) => {
      const game = window.__BAC__!;
      const s = game.snapshot().state;
      const a = s.entities.find((e) => e.id === 1)!;
      const b = s.entities.find((e) => e.id === 3)!;
      const pa = game.screenPoint(1)!,
        pb = game.screenPoint(3)!;
      const scale = (pb.x - pa.x) / (b.x - a.x);
      return { x: pa.x + (wx! - a.x) * scale, y: pa.y + (wy! - a.y) * scale };
    },
    [x, y],
  );
}

/** Screen position of a tile centre; entity 3 is a blue starting Sentinel. */
const tilePoint = (page: Page, tileX: number, tileY: number) =>
  worldPoint(page, (tileX + 0.5) * 1000, (tileY + 0.5) * 1000);

/** A native click must land inside the visible canvas, so fixtures stay in frame at both sizes. */
function expectOnScreen(page: Page, point: ScreenPoint) {
  const size = page.viewportSize()!;
  expect(point.x).toBeGreaterThan(0);
  expect(point.x).toBeLessThan(size.width);
  expect(point.y).toBeGreaterThan(0);
  expect(point.y).toBeLessThan(size.height);
}

/**
 * Selects the player's headquarters with a native click. The point is read
 * again on every attempt, so a camera that is still settling cannot leave the
 * click on the wrong spot, and the attempt only counts once the panel shows it.
 */
async function selectHeadquarters(page: Page) {
  await expect(async () => {
    const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
    expectOnScreen(page, hq);
    await page.mouse.click(hq.x, hq.y);
    await expect(page.locator("#selection-title")).toHaveText("Headquarters", {
      timeout: 2000,
    });
  }).toPass({ timeout: 20_000 });
}

const state = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);

/** The player's own Iron Dome. */
const dome = async (page: Page) =>
  (await state(page)).entities.find(
    (e) => e.kind === "iron-dome" && e.owner === 0,
  );

async function drawnView(page: Page) {
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.viewDrawn()), {
      timeout: 15_000,
    })
    .toBe(true);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.getByRole("button", { name: /^Resume/ }).click();
  await drawnView(page);
});

/**
 * Builds an Iron Dome at DOME_TILE with native clicks on the headquarters, its
 * build button and the site, then finishes its construction while paused.
 * Returns the player's credits right after the site was placed.
 */
async function buildDome(page: Page) {
  const build = page.getByRole("button", { name: /Build Iron Dome/ });
  await selectHeadquarters(page);
  await expect(build).toBeEnabled();
  await build.click();
  await expect(build).toHaveAttribute("aria-pressed", "true");
  const site = await tilePoint(page, DOME_TILE.x, DOME_TILE.y);
  expectOnScreen(page, site);
  await page.mouse.move(site.x, site.y);
  await expect(page.locator("#message")).toHaveText(
    "Left click to build the Iron Dome.",
  );
  await page.mouse.click(site.x, site.y);
  await expect(build).toHaveAttribute("aria-pressed", "false");
  await expect
    .poll(async () => (await dome(page))?.construction)
    .toBeGreaterThan(0);
  const placed = (await state(page)).players[0].credits;
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.evaluate(() => window.__BAC__!.advance(310));
  expect((await dome(page))!.construction).toBe(0);
  return placed;
}

/**
 * Orders an airstrike for the opponent through the simulation's own command
 * path, centred on a tile of the player's side of the map.
 */
async function enemyAirstrike(page: Page, tileX: number, tileY: number) {
  return page.evaluate(
    async ([path, x, y]) => {
      const { submitCommand } = await import(/* @vite-ignore */ path as string);
      const session = "/src/game/session.ts";
      const { view } = await import(/* @vite-ignore */ session);
      view.state.players[1].credits = 1000;
      const hq = view.state.entities.find(
        (e: { kind: string; owner: number }) =>
          e.kind === "headquarters" && e.owner === 1,
      );
      return submitCommand(view.state, {
        type: "airstrike",
        tick: view.state.tick,
        playerId: 1,
        headquartersId: hq.id,
        tileX: x,
        tileY: y,
      });
    },
    [simulation, tileX, tileY] as const,
  );
}

/** Runs a whole enemy pass tick by tick and counts what the battle reported. */
function runPass(page: Page) {
  return page.evaluate((limit) => {
    const game = window.__BAC__!;
    const seen = new Set<string>();
    const impactTiles: number[] = [];
    let intercepted = 0,
      impacts = 0,
      interceptTick = -1;
    for (let i = 0; i < limit; i++) {
      game.advance(1);
      const s = game.snapshot().state;
      for (const e of s.events) {
        const key = `${e.type}:${e.tick}:${e.entityId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (e.type === "airstrike-intercepted") {
          intercepted++;
          interceptTick = e.tick;
        }
        if (e.type === "airstrike-impact") {
          impacts++;
          impactTiles.push(Math.floor(e.to.x / 1000));
        }
      }
      if (i > 5 && s.airstrikes.length === 0) break;
    }
    return {
      intercepted,
      impacts,
      impactTiles,
      interceptTick,
      left: game.snapshot().state.airstrikes.length,
    };
  }, PASS_TICKS);
}

test("builds an Iron Dome from the headquarters next to the other defenses", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await expect(
    page.getByRole("button", { name: /Build Iron Dome/ }),
  ).toBeHidden();
  const credits = (await state(page)).players[0].credits;
  await selectHeadquarters(page);
  await expect(page.locator("#build-iron-dome-cost")).toHaveText("◆ 300");
  for (const name of [/Build Turret/, /Build Sniper Tower/, /Build Iron Dome/])
    await expect(page.getByRole("button", { name })).toBeVisible();
  await page.keyboard.press("Escape");

  const placed = await buildDome(page);
  // The cost was charged on placement; a little income may have arrived.
  expect(placed).toBeLessThanOrEqual(credits - 300 + 40);
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
  const built = (await dome(page))!;
  const point = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    built.id,
  );
  await page.mouse.click(point.x, point.y);
  await expect(page.locator("#selection-title")).toHaveText("Iron Dome");
  // An air-only battery says what it shoots, not "enemies".
  await expect(page.locator("#selection-description")).toHaveText(
    "Guarding · shoots aircraft in range",
  );
  expect(errors).toEqual([]);
});

test("one shot destroys an enemy Aircraft, and it ignores ground units", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await buildDome(page);
  // Stage an enemy Aircraft and an enemy Sentinel, both inside its range.
  const ids = await page.evaluate(
    async ([path, domeX, domeY]) => {
      const { spawnEntity } = await import(/* @vite-ignore */ path);
      const session = "/src/game/session.ts";
      const { view } = await import(/* @vite-ignore */ session);
      const plane = spawnEntity(view.state, "aircraft", 1, {
        x: (domeX + 4.5) * 1000,
        y: (domeY + 0.5) * 1000,
      });
      const sentinel = spawnEntity(view.state, "soldier", 1, {
        x: (domeX + 3.5) * 1000,
        y: (domeY + 1.5) * 1000,
      });
      plane.order = { type: "idle" };
      sentinel.order = { type: "idle" };
      return { plane: plane.id, sentinel: sentinel.id };
    },
    [simulation, DOME_TILE.x, DOME_TILE.y] as const,
  );
  const shots = await page.evaluate((id) => {
    const game = window.__BAC__!;
    const fired = new Set<number>();
    for (let i = 0; i < 40; i++) {
      game.advance(1);
      for (const e of game.snapshot().state.events)
        if (e.type === "shot" && e.owner === 0) fired.add(e.tick);
    }
    return { count: fired.size, id };
  }, ids.plane);
  const after = await state(page);
  // The Aircraft is gone after the dome's first shot; the Sentinel, nearer to
  // the dome than the Aircraft was and in range the whole time, was never
  // fired at by it.
  expect(after.entities.some((e) => e.id === ids.plane && e.health > 0)).toBe(
    false,
  );
  expect(shots.count).toBeGreaterThanOrEqual(1);
  const sentinel = after.entities.find((e) => e.id === ids.sentinel);
  expect(sentinel).toBeDefined();
  expect(sentinel!.health).toBe(sentinel!.maxHealth);
  expect(errors).toEqual([]);
});

test("without an Iron Dome all three airstrike missiles land", async ({
  page,
}) => {
  await page.getByRole("button", { name: /^Pause/ }).click();
  expect((await enemyAirstrike(page, STRIKE_TILE.x, STRIKE_TILE.y)).ok).toBe(
    true,
  );
  const pass = await runPass(page);
  expect(pass).toMatchObject({ intercepted: 0, impacts: 3, left: 0 });
});

test("an Iron Dome shoots down an enemy airstrike's plane before any missile lands", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await buildDome(page);
  expect((await enemyAirstrike(page, STRIKE_TILE.x, STRIKE_TILE.y)).ok).toBe(
    true,
  );
  const pass = await runPass(page);
  expect(pass.intercepted).toBe(1);
  expect(pass.impacts).toBe(0);
  expect(pass.left).toBe(0);
  expect(errors).toEqual([]);
});

test("a missile already released when the plane is shot down still lands", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const { drops, engaged, released } = lateInterception(LATE_STRIKE_TILE);
  // The fixture really is "after the first release, before the last".
  expect(engaged).toBeGreaterThan(0);
  expect(released.length).toBeGreaterThan(0);
  expect(released.length).toBeLessThan(drops.length);
  await buildDome(page);
  expect(
    (await enemyAirstrike(page, LATE_STRIKE_TILE.x, LATE_STRIKE_TILE.y)).ok,
  ).toBe(true);
  const pass = await runPass(page);
  expect(pass.intercepted).toBe(1);
  // Exactly the released missiles landed, in the order they were released.
  expect(pass.impactTiles).toEqual(released.map((d) => d.tileX));
  expect(pass.left).toBe(0);
  expect(errors).toEqual([]);
});

/** Saves a crop of the battlefield around a point, for the PR. */
async function crop(
  page: Page,
  testInfo: TestInfo,
  name: string,
  around: ScreenPoint,
) {
  await mkdir("output/playwright", { recursive: true });
  // Keep the pause banner out of the captured picture.
  await page.addStyleTag({ content: "#paused-banner{visibility:hidden}" });
  const size = page.viewportSize()!;
  const width = 360,
    height = 260;
  const x = Math.max(0, Math.min(size.width - width, around.x - width / 2));
  const y = Math.max(0, Math.min(size.height - height, around.y - height / 2));
  await page.screenshot({
    path: `output/playwright/iron-dome-staged-${name}-${testInfo.project.name}.png`,
    clip: { x, y, width, height },
  });
}

test("staged evidence: the dome ready and the plane shot down", async ({
  page,
}, testInfo) => {
  await buildDome(page);
  const dome1 = (await dome(page))!;
  await drawnView(page);
  await crop(page, testInfo, "ready", await worldPoint(page, dome1.x, dome1.y));
  expect((await enemyAirstrike(page, STRIKE_TILE.x, STRIKE_TILE.y)).ok).toBe(
    true,
  );
  // Stop on the tick the dome fires, with the plane still in the air.
  const at = await page.evaluate((limit) => {
    const game = window.__BAC__!;
    for (let i = 0; i < limit; i++) {
      game.advance(1);
      const hit = game
        .snapshot()
        .state.events.find((e) => e.type === "airstrike-intercepted");
      if (hit) return hit.to;
    }
    return null;
  }, PASS_TICKS);
  expect(at).not.toBeNull();
  await drawnView(page);
  await crop(
    page,
    testInfo,
    "shot-down",
    await worldPoint(page, (dome1.x + at!.x) / 2, (dome1.y + at!.y) / 2),
  );
});

test("staged evidence: the plane shot down while a released missile is still falling", async ({
  page,
}, testInfo) => {
  const { released } = lateInterception(LATE_STRIKE_TILE);
  await buildDome(page);
  const built = (await dome(page))!;
  expect(
    (await enemyAirstrike(page, LATE_STRIKE_TILE.x, LATE_STRIKE_TILE.y)).ok,
  ).toBe(true);
  // Stop on the tick the dome fires: the plane is destroyed, the strike record
  // stays, and the released missile is in the air.
  const at = await page.evaluate((limit) => {
    const game = window.__BAC__!;
    for (let i = 0; i < limit; i++) {
      game.advance(1);
      const s = game.snapshot().state;
      const hit = s.events.find((e) => e.type === "airstrike-intercepted");
      if (hit)
        return {
          to: hit.to,
          downedAge: s.airstrikes[0]?.downedAge ?? null,
          flights: s.airstrikes.length,
        };
    }
    return null;
  }, PASS_TICKS);
  expect(at).not.toBeNull();
  expect(at!.flights).toBe(1);
  expect(at!.downedAge).not.toBeNull();
  await drawnView(page);
  const plane = await worldPoint(page, at!.to.x, at!.to.y);
  expectOnScreen(page, plane);
  await crop(
    page,
    testInfo,
    "shot-down-missile-falling",
    await worldPoint(page, (built.x + at!.to.x) / 2, (built.y + at!.to.y) / 2),
  );
  // The released missile then lands.
  const landed = await page.evaluate(() => {
    const game = window.__BAC__!;
    const tiles: number[] = [];
    for (let i = 0; i < 30; i++) {
      game.advance(1);
      for (const e of game.snapshot().state.events)
        if (e.type === "airstrike-impact")
          tiles.push(Math.floor(e.to.x / 1000));
    }
    return [...new Set(tiles)];
  });
  expect(landed).toEqual(released.map((d) => d.tileX));
});
