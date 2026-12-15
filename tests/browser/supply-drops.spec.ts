import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { selectBattlefield } from "./menu-helpers";
import type { view as gameView } from "../../apps/web/src/game/session";
import { restartFromPause } from "./match-controls";

/**
 * Contested supply drops (#239), driven through native input at both
 * viewport sizes. Run with:
 *   pnpm test:browser:feature tests/browser/supply-drops.spec.ts
 *
 * Expected client surface: a `role="status"` element `#supply-alert` that is
 * present and empty while no drop is active. Its text and `data-state` tell
 * the crate's state apart without colour:
 *   announced  "Supply drop in m:ss" (the time is in its accessible text)
 *   neutral    "Supply crate open · expires m:ss"
 *   contested  "Supply crate contested · expires m:ss"
 *   blue / red "Blue holding the crate · n s" / "Red holding the crate · n s"
 * and the outcomes "Supply captured: +250", "Red captured the supply crate"
 * and "Supply crate expired". `data-state` is empty when there is no crate.
 *
 * Under fog of war (#103) the crate's site and countdown stay public, but who
 * holds it is shown only once Blue has explored the crate's tile: until then
 * a Red hold reads as open, and Red's capture as "Supply crate claimed".
 */

/** Any status of a landed crate. */
const LANDED_TEXT =
  /^(Supply crate (open|contested) · expires \d:\d\d|(Blue|Red) holding the crate · \d s)$/;

/**
 * A fixed match seed passed in the URL (`?seed=`), so a restart replays the
 * same match. Without it every match gets a fresh seed.
 */
const SEED = 3141592653;
/**
 * The first crate lands on one of the two centre tiles by seed parity: even
 * seeds on SUPPLY_CENTRE (36,23), odd seeds on its half-turn mirror (35,24).
 * SEED is odd, so this match's first crate lands on the mirror.
 */
const FIRST_SITE = { tileX: 35, tileY: 24 };
/** SUPPLY_DROP.reward; the status text shows it too. */
const REWARD = 250;
/** SUPPLY_DROP.firstLandTick: the first crate lands at 0:30. */
const FIRST_LAND = 600;
/** SUPPLY_DROP.noticeTicks: it is announced 15 s earlier. */
const NOTICE = 300;
/** SUPPLY_DROP.lifetimeTicks. */
const LIFETIME = 900;
/** SUPPLY_DROP.intervalTicks: the next crate lands 90 s after the last. */
const INTERVAL = 1800;
/** Changed pixels that count as a drawn marker in the clipped battlefield. */
const MARKER_PIXELS = 80;
/** Changed pixels that count as a drawn marker on the minimap near the site. */
const MINIMAP_PIXELS = 8;

type Drop = {
  tileX: number;
  tileY: number;
  landTick: number;
  holder: 0 | 1 | null;
  progress: number;
};

const sessionPath = "/src/game/session.ts";
const rendererPath = "/src/game/create-renderer.ts";

async function start(page: Page, path = `/?seed=${SEED}`) {
  await page.goto(path);
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await pause(page);
}

async function pause(page: Page) {
  await page.getByRole("button", { name: /^Pause/ }).click();
  await expect(page.getByRole("button", { name: /^Resume/ })).toBeVisible();
}

/**
 * Test setup only: removes Red's army, Harvester and credits, so the
 * opponent cannot contest the crate and the capture is deterministic. Red's
 * headquarters stays; everything else runs under normal match rules.
 */
async function disarmRed(page: Page) {
  await page.evaluate(async (path) => {
    const { view }: { view: typeof gameView } = await import(
      /* @vite-ignore */ path
    );
    view.state.entities = view.state.entities.filter(
      (e) => e.owner === 0 || e.kind === "headquarters",
    );
    view.state.players[1].credits = 0;
    // The opponent queues a Harvester on its first decision, before the test
    // pauses; without clearing it Red rebuilds an army and wipes out Blue.
    for (const e of view.state.entities) if (e.owner === 1) e.queue = [];
  }, sessionPath);
}

const state = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);

const supplyDrop = async (page: Page) =>
  (await state(page)).supplyDrop as Drop | null;

/** Advances one tick at a time until a drop is announced. */
async function untilAnnounced(
  page: Page,
): Promise<{ tick: number; drop: Drop }> {
  return page.evaluate(async (path) => {
    const { view }: { view: typeof gameView } = await import(
      /* @vite-ignore */ path
    );
    for (let i = 0; i < 4000 && !view.state.supplyDrop; i++)
      window.__BAC__!.advance(1);
    return {
      tick: view.state.tick,
      drop: structuredClone(view.state.supplyDrop) as Drop,
    };
  }, sessionPath);
}

async function advanceTo(page: Page, tick: number) {
  const now = (await state(page)).tick;
  expect(tick).toBeGreaterThan(now);
  const result = await page.evaluate(
    (ticks) => window.__BAC__!.advance(ticks),
    tick - now,
  );
  expect(result.tick).toBe(tick);
}

/** Minimap canvas pixels within six pixels of a tile's centre. */
function minimapPixels(page: Page, tileX: number, tileY: number) {
  return page.evaluate(
    ({ tileX, tileY }) => {
      const canvas = document.querySelector<HTMLCanvasElement>("#minimap")!;
      const perTile = canvas.width / window.__BAC__!.snapshot().state.map.width;
      const x = Math.round((tileX + 0.5) * perTile) - 6,
        y = Math.round((tileY + 0.5) * perTile) - 6;
      return Array.from(
        canvas.getContext("2d")!.getImageData(x, y, 12, 12).data,
      );
    },
    { tileX, tileY },
  );
}

function changedMinimap(a: number[], b: number[]): number {
  let changed = 0;
  for (let i = 0; i < a.length; i += 4)
    if (
      Math.max(
        Math.abs(a[i]! - b[i]!),
        Math.abs(a[i + 1]! - b[i + 1]!),
        Math.abs(a[i + 2]! - b[i + 2]!),
      ) > 24
    )
      changed++;
  return changed;
}

/** Pixels that differ clearly between two PNG screenshots of equal size. */
function changedPixels(page: Page, a: Buffer, b: Buffer) {
  return page.evaluate(
    async ([a, b]) => {
      const load = async (data: string) => {
        const decoded = await fetch(`data:image/png;base64,${data}`);
        const image = await createImageBitmap(await decoded.blob());
        const context = new OffscreenCanvas(
          image.width,
          image.height,
        ).getContext("2d")!;
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height).data;
      };
      const [x, y] = await Promise.all([load(a), load(b)]);
      let changed = 0;
      for (let i = 0; i < x.length; i += 4)
        if (
          Math.max(
            Math.abs(x[i]! - y[i]!),
            Math.abs(x[i + 1]! - y[i + 1]!),
            Math.abs(x[i + 2]! - y[i + 2]!),
          ) > 24
        )
          changed++;
      return changed;
    },
    [a.toString("base64"), b.toString("base64")] as const,
  );
}

/**
 * The site's tile centre in page pixels for the last drawn camera, using the
 * same transform as `__BAC__.screenPoint` (the site is not an entity).
 */
function sitePoint(page: Page, tileX: number, tileY: number) {
  return page.evaluate(
    async ({ tileX, tileY, path }) => {
      const { battle } = await import(/* @vite-ignore */ path);
      const camera = battle.cameras.main,
        rect = document.getElementById("game")!.getBoundingClientRect();
      const world = { x: tileX * 1000 + 500, y: tileY * 1000 + 500 };
      return {
        x: rect.left + (world.x * 0.04 - camera.worldView.x) * camera.zoom,
        y: rect.top + (world.y * 0.04 - camera.worldView.y) * camera.zoom,
        tile: 40 * camera.zoom,
      };
    },
    { tileX, tileY, path: rendererPath },
  );
}

type Box = { x: number; y: number; width: number; height: number };
const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;
const inside = (a: Box, b: Box) =>
  a.x >= b.x &&
  a.y >= b.y &&
  a.x + a.width <= b.x + b.width &&
  a.y + a.height <= b.y + b.height;

/**
 * Moves the camera with native minimap clicks until the site is fully on the
 * battlefield and clear of the pause banner and the panels drawn over it;
 * returns the clip around the site.
 */
async function frameSite(page: Page, drop: Drop): Promise<Box> {
  const { width, height } = (await state(page)).map;
  const minimap = page.locator("#minimap");
  const field = (await page.locator("#game canvas").boundingBox())!;
  // Interface panels drawn over the battlefield.
  const covers: Box[] = [];
  for (const selector of [
    "#paused-banner",
    ".minimap-panel",
    ".battlefield-alerts",
    "#home",
    ".map-heading",
  ]) {
    const box = await page.locator(selector).boundingBox();
    if (box) covers.push(box);
  }
  for (const [dx, dy] of [
    [-6, 0],
    [6, 0],
    [-6, -4],
    [6, 4],
    [-6, 4],
    [6, -4],
    [0, 0],
  ] as const) {
    const tx = Math.max(0, Math.min(width - 1, drop.tileX + dx)),
      ty = Math.max(0, Math.min(height - 1, drop.tileY + dy));
    const box = (await minimap.boundingBox())!;
    await minimap.click({
      position: {
        x: ((tx + 0.5) / width) * box.width,
        y: ((ty + 0.5) / height) * box.height,
      },
    });
    await page.waitForFunction(() => window.__BAC__!.viewDrawn());
    const at = await sitePoint(page, drop.tileX, drop.tileY);
    const half = Math.round(at.tile * 1.25);
    const clip = {
      x: Math.round(at.x) - half,
      y: Math.round(at.y) - half,
      width: 2 * half,
      height: 2 * half,
    };
    if (inside(clip, field) && !covers.some((c) => overlaps(clip, c)))
      return clip;
  }
  throw new Error("No camera position shows the site clear of the banner");
}

/**
 * The status text is laid out on a single line: its text boxes share one
 * top edge, and the element is no taller than one line plus its padding.
 */
async function expectOneLine(page: Page) {
  const layout = await page.locator("#supply-alert").evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const tops = new Set(
      [...range.getClientRects()]
        .filter((rect) => rect.width > 0)
        .map((rect) => Math.round(rect.top)),
    );
    const style = getComputedStyle(element);
    const line = Math.max(
      ...[...range.getClientRects()].map((rect) => rect.height),
    );
    return {
      text: element.textContent,
      lines: tops.size,
      content:
        element.getBoundingClientRect().height -
        parseFloat(style.paddingTop) -
        parseFloat(style.paddingBottom) -
        parseFloat(style.borderTopWidth) -
        parseFloat(style.borderBottomWidth),
      line,
    };
  });
  expect(layout.lines, JSON.stringify(layout)).toBe(1);
  expect(layout.content, JSON.stringify(layout)).toBeLessThan(
    1.5 * layout.line,
  );
}

test("a supply drop is announced, lands and is captured by Sentinels sent with native input", async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  const alert = page.locator("#supply-alert");

  // Pass 1: find where the first crate of the URL's seed drops.
  await start(page);
  expect((await state(page)).seed).toBe(SEED);
  await disarmRed(page);
  await expect(alert).toHaveAttribute("role", "status");
  await expect(alert).toHaveText("");
  const first = await untilAnnounced(page);
  expect(first.drop).not.toBeNull();
  const announcedAt = first.tick - 1;
  expect(announcedAt).toBe(FIRST_LAND - NOTICE);
  expect(first.drop.landTick).toBe(FIRST_LAND);
  expect(SEED % 2).toBe(1);
  expect({ tileX: first.drop.tileX, tileY: first.drop.tileY }).toEqual(
    FIRST_SITE,
  );
  await expect(alert).toHaveText(/^Supply drop in 0:(14|15)$/);
  await expectOneLine(page);
  await expect(
    page.getByRole("status").filter({ hasText: /^Supply drop in / }),
  ).toBeVisible();

  // Pass 2: the URL's seed survives a native restart, so the match and its
  // drop repeat and the site can be framed before it is announced. The
  // match runs live only until the pause; the camera is framed while paused
  // at the notice tick.
  await restartFromPause(page);
  await expect(alert).toHaveText("");
  await pause(page);
  expect((await state(page)).seed).toBe(SEED);
  expect((await state(page)).tick).toBeLessThan(announcedAt);
  await disarmRed(page);
  await advanceTo(page, announcedAt);
  expect(await supplyDrop(page)).toBeNull();

  const canvas = page.locator("#game canvas");
  // Point at the battlefield's corner: the pause banner covers its centre.
  const field = (await canvas.boundingBox())!;
  await page.mouse.move(field.x + 60, field.y + 60);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -200);
  await page.waitForFunction(async (path) => {
    const { battle } = await import(/* @vite-ignore */ path);
    return battle.cameras.main.zoom >= 1.5;
  }, rendererPath);
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  const clip = await frameSite(page, first.drop);
  const minimapBefore = await minimapPixels(
    page,
    first.drop.tileX,
    first.drop.tileY,
  );
  const before = await page.screenshot({ clip });
  const noise = await changedPixels(
    page,
    before,
    await page.screenshot({ clip }),
  );
  expect(noise).toBeLessThan(MARKER_PIXELS / 4);

  // Announcement: same site, landing marker on the battlefield and minimap.
  await page.evaluate(() => window.__BAC__!.advance(1));
  expect(await supplyDrop(page)).toEqual(first.drop);
  await expect(alert).toHaveText(/^Supply drop in 0:(14|15)$/);
  await expect
    .poll(
      async () =>
        changedMinimap(
          minimapBefore,
          await minimapPixels(page, first.drop.tileX, first.drop.tileY),
        ),
      { timeout: 20_000 },
    )
    .toBeGreaterThan(MINIMAP_PIXELS);
  let announced = before;
  await expect
    .poll(
      async () => {
        announced = await page.screenshot({ clip });
        return changedPixels(page, before, announced);
      },
      { timeout: 20_000 },
    )
    .toBeGreaterThan(MARKER_PIXELS + noise);
  await page.screenshot({ path: info.outputPath("supply-announced.png") });
  // Mid-notice: the countdown follows the simulation, 5 s before landing.
  await advanceTo(page, first.drop.landTick - 100);
  await expect(alert).toHaveText(/^Supply drop in 0:0[45]$/);

  // Landing: the crate and capture ring replace the landing marker.
  await advanceTo(page, first.drop.landTick + 1);
  // Nobody has reached the ring yet: the crate is open, 899 ticks to expiry.
  await expect(alert).toHaveText("Supply crate open · expires 0:45");
  await expect(alert).toHaveAttribute("data-state", "neutral");
  await expectOneLine(page);
  await expect
    .poll(
      async () =>
        changedPixels(page, announced, await page.screenshot({ clip })),
      { timeout: 20_000 },
    )
    .toBeGreaterThan(MARKER_PIXELS + noise);
  await page.screenshot({ path: info.outputPath("supply-landed.png") });

  // Native orders: select the army with G and right-click the crate.
  const army = (await state(page)).entities
    .filter((e) => e.owner === 0 && e.kind === "soldier")
    .map((e) => e.id)
    .sort((a, b) => a - b);
  expect(army.length).toBeGreaterThanOrEqual(1);
  await page.getByRole("button", { name: /^Resume/ }).click();
  const site = await sitePoint(page, first.drop.tileX, first.drop.tileY);
  await page.mouse.click(site.x, site.y);
  await page.keyboard.press("g");
  await expect
    .poll(async () =>
      (await page.evaluate(() => window.__BAC__!.snapshot().selected)).sort(
        (a, b) => a - b,
      ),
    )
    .toEqual(army);
  await page.mouse.click(site.x, site.y, { button: "right" });
  await expect
    .poll(async () =>
      (await state(page)).entities
        .filter((e) => army.includes(e.id))
        .every(
          (e) => e.order.type === "move" || e.order.type === "attack-move",
        ),
    )
    .toBe(true);
  await pause(page);

  // Advance through the walk and the hold, then check the single payment.
  const beforeCapture = await state(page);
  const end = await page.evaluate(
    ({ path, expiry }) =>
      import(/* @vite-ignore */ path).then(
        ({ view }: { view: typeof gameView }) => {
          while (view.state.supplyDrop && view.state.tick < expiry)
            window.__BAC__!.advance(5);
          return structuredClone(view.state);
        },
      ),
    { path: sessionPath, expiry: first.drop.landTick + LIFETIME },
  );
  expect(end.supplyDrop).toBeNull();
  expect(end.tick).toBeLessThan(first.drop.landTick + LIFETIME);
  expect(
    end.players[0].credits -
      beforeCapture.players[0].credits -
      (end.players[0].gathered - beforeCapture.players[0].gathered),
  ).toBe(REWARD);
  expect(end.players[1].credits).toBe(0);
  await expect(alert).toHaveText(`Supply captured: +${REWARD}`);
  await expectOneLine(page);
  await expect
    .poll(async () =>
      Number((await page.locator("#credits").innerText()).replace(/\D/g, "")),
    )
    .toBe(end.players[0].credits);
  await page.screenshot({ path: info.outputPath("supply-captured.png") });
  expect(errors).toEqual([]);
});

/**
 * Restarts natively from the pause banner (pausing first if the match runs),
 * confirming the restart (#191), and returns the new match's seed.
 */
async function restartSeed(page: Page): Promise<number> {
  if (await page.getByRole("button", { name: /^Pause/ }).isVisible())
    await pause(page);
  await page.evaluate(async (path) => {
    const { view }: { view: typeof gameView } = await import(
      /* @vite-ignore */ path
    );
    (window as unknown as { previousMatch: unknown }).previousMatch =
      view.state;
  }, sessionPath);
  await restartFromPause(page);
  await page.waitForFunction(async (path) => {
    const { view }: { view: typeof gameView } = await import(
      /* @vite-ignore */ path
    );
    return (
      view.state !==
      (window as unknown as { previousMatch: unknown }).previousMatch
    );
  }, sessionPath);
  return (await state(page)).seed;
}

test("each match without a seed in the URL gets a fresh seed; a URL seed is kept", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const uint32 = (seed: number) =>
    Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff;

  await start(page, "/");
  const seeds = [(await state(page)).seed];
  // Two random 32-bit seeds collide about once in four billion matches; try
  // up to three restarts so a collision cannot fail the test.
  for (let i = 0; i < 3 && new Set(seeds).size < 2; i++)
    seeds.push(await restartSeed(page));
  for (const seed of seeds) expect(uint32(seed), String(seed)).toBe(true);
  expect(new Set(seeds).size).toBeGreaterThan(1);
  expect(seeds.some((seed) => seed !== 2026)).toBe(true);

  // With `?seed=` every restart replays the same seed.
  await start(page);
  expect((await state(page)).seed).toBe(SEED);
  expect(await restartSeed(page)).toBe(SEED);
  expect(await restartSeed(page)).toBe(SEED);
  expect(errors).toEqual([]);
});

test("the supply status clears when the match ends with a crate on the field", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const alert = page.locator("#supply-alert");
  await start(page);
  await advanceTo(page, FIRST_LAND + 1);
  // Red's army may already be walking to the crate, so any landed state.
  await expect(alert).toHaveText(LANDED_TEXT);
  await expect(alert).toHaveAttribute(
    "data-state",
    /^(neutral|contested|blue|red)$/,
  );

  // Staged victory, as in match-summary.spec.ts: Red's headquarters is set
  // to zero health and the next tick removes it, with the crate still out.
  await page.evaluate(async (path) => {
    const { view }: { view: typeof gameView } = await import(
      /* @vite-ignore */ path
    );
    view.state.entities.find(
      (e) => e.owner === 1 && e.kind === "headquarters",
    )!.health = 0;
  }, sessionPath);
  await page.evaluate(() => window.__BAC__!.advance(1));
  const ended = await state(page);
  expect(ended.outcome).toBe("blue");
  expect(ended.supplyDrop).not.toBeNull();
  await expect(page.locator("#result-screen")).toBeVisible();
  await expect(alert).toHaveText("");

  await page.getByRole("button", { name: "Inspect battlefield" }).click();
  await expect(page.locator("#result-screen")).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Return to results" }),
  ).toBeVisible();
  await expect(alert).toHaveText("");
  expect(errors).toEqual([]);
});

test("the field manual explains that Harvesters and buildings neither capture nor block", async ({
  page,
}) => {
  await start(page);
  await page.getByRole("button", { name: "How to play" }).click();
  const manual = page.getByRole("dialog");
  await expect(manual).toContainText("Field manual");
  await expect(manual).toContainText(
    "Harvesters and buildings neither capture nor block",
  );
});

const simulationPath = `/@fs/${resolve("packages/simulation/src/index.ts").replaceAll("\\", "/")}`;

/**
 * Test setup only: both headquarters remain, nothing else, and Red has no
 * credits or queue, so only the units a test stages reach the crate.
 */
async function clearField(page: Page) {
  await page.evaluate(async (path) => {
    const { view }: { view: typeof gameView } = await import(
      /* @vite-ignore */ path
    );
    view.state.entities = view.state.entities.filter(
      (e) => e.kind === "headquarters",
    );
    view.state.players[1].credits = 0;
    for (const e of view.state.entities) e.queue = [];
  }, sessionPath);
}

/**
 * Stages a Sentinel of `owner` on the crate's tile with the simulation's own
 * factory. It holds fire and stays, so a staged ring stays as staged.
 */
function stageSentinel(page: Page, owner: 0 | 1, drop: Drop, dx: number) {
  return page.evaluate(
    async ({ simulation, session, owner, drop, dx }) => {
      const { spawnEntity } = (await import(
        /* @vite-ignore */ simulation
      )) as typeof import("../../packages/simulation/src");
      const { view }: { view: typeof gameView } = await import(
        /* @vite-ignore */ session
      );
      const unit = spawnEntity(view.state, "soldier", owner, {
        x: drop.tileX * 1000 + 500 + dx,
        y: drop.tileY * 1000 + 500,
      });
      unit.weapon!.nextAttack = Number.MAX_SAFE_INTEGER;
      return unit.id;
    },
    { simulation: simulationPath, session: sessionPath, owner, drop, dx },
  );
}

async function removeEntity(page: Page, id: number) {
  await page.evaluate(
    async ({ path, id }) => {
      const { view }: { view: typeof gameView } = await import(
        /* @vite-ignore */ path
      );
      view.state.entities = view.state.entities.filter((e) => e.id !== id);
    },
    { path: sessionPath, id },
  );
}

/**
 * Minimap pixels on the crate's capture ring: those between 4 and 8.5 canvas
 * pixels from the site's centre (the ring's radius is 1.5 tiles, 6 pixels at
 * 4 pixels per tile). Units staged within 300 of the centre and the crate
 * itself stay inside 4 pixels, so only the ring's drawing changes these.
 */
function minimapRing(page: Page, drop: Drop) {
  return page.evaluate(({ tileX, tileY }) => {
    const canvas = document.querySelector<HTMLCanvasElement>("#minimap")!;
    const perTile = canvas.width / window.__BAC__!.snapshot().state.map.width;
    const cx = (tileX + 0.5) * perTile,
      cy = (tileY + 0.5) * perTile;
    const left = Math.floor(cx - 10),
      top = Math.floor(cy - 10);
    const data = canvas.getContext("2d")!.getImageData(left, top, 20, 20).data;
    const ring: number[] = [];
    for (let y = 0; y < 20; y++)
      for (let x = 0; x < 20; x++) {
        const d = Math.hypot(left + x + 0.5 - cx, top + y + 0.5 - cy);
        if (d < 4 || d > 8.5) continue;
        const i = 4 * (y * 20 + x);
        ring.push(data[i]!, data[i + 1]!, data[i + 2]!, data[i + 3]!);
      }
    return ring;
  }, drop);
}

/**
 * The crate's state as the status line, the alert's `data-state` and the
 * minimap ring show it, read after the frame that drew it.
 */
async function expectState(
  page: Page,
  dataState: string,
  text: string | RegExp,
) {
  const alert = page.locator("#supply-alert");
  await expect(alert).toHaveAttribute("data-state", dataState);
  await expect(alert).toHaveText(text);
  await expectOneLine(page);
}

test("neutral, contested and held crates read without colour on the status line, alert state and minimap", async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  const alert = page.locator("#supply-alert");

  await start(page);
  await clearField(page);
  await expect(alert).toHaveText("");
  await expect(alert).toHaveAttribute("data-state", "");

  // Announced: 299 ticks before landing is 0:15, and screen readers get the
  // time too, not only "Supply drop in".
  const { drop } = await untilAnnounced(page);
  expect(drop.landTick).toBe(FIRST_LAND);
  await expectState(page, "announced", "Supply drop in 0:15");
  // The accessibility tree (aria-hidden parts left out) carries the time,
  // as the live region's text or its label.
  await expect.poll(() => alert.ariaSnapshot()).toMatch(/Supply drop in 0:15/);

  // Neutral: landed, nobody in the ring, 899 ticks (0:45) to expiry.
  await advanceTo(page, drop.landTick + 1);
  await expectState(page, "neutral", "Supply crate open · expires 0:45");
  const neutral = await minimapRing(page, drop);
  await page.screenshot({ path: info.outputPath("supply-neutral.png") });

  // Contested: one Sentinel of each side in the ring.
  const blue = await stageSentinel(page, 0, drop, -300);
  const red = await stageSentinel(page, 1, drop, 300);
  await page.evaluate(() => window.__BAC__!.advance(1));
  expect(await supplyDrop(page)).toMatchObject({ holder: null, progress: 0 });
  await expectState(page, "contested", "Supply crate contested · expires 0:45");
  const contested = await minimapRing(page, drop);
  expect(changedMinimap(neutral, contested)).toBeGreaterThan(MINIMAP_PIXELS);
  await page.screenshot({ path: info.outputPath("supply-contested.png") });

  // Blue holding: 99 ticks left is 5 s, 50 ticks left is 3 s (rounded up).
  await removeEntity(page, red);
  await page.evaluate(() => window.__BAC__!.advance(1));
  expect(await supplyDrop(page)).toMatchObject({ holder: 0, progress: 1 });
  await expectState(page, "blue", "Blue holding the crate · 5 s");
  await page.evaluate(() => window.__BAC__!.advance(49));
  expect(await supplyDrop(page)).toMatchObject({ holder: 0, progress: 50 });
  await expectState(page, "blue", "Blue holding the crate · 3 s");
  // Half the progress arc is drawn on the minimap ring.
  const held = await minimapRing(page, drop);
  expect(changedMinimap(neutral, held)).toBeGreaterThan(MINIMAP_PIXELS);
  expect(changedMinimap(contested, held)).toBeGreaterThan(MINIMAP_PIXELS);
  await page.screenshot({ path: info.outputPath("supply-blue.png") });

  // Red takes over: the count restarts, then Red is paid.
  await removeEntity(page, blue);
  await stageSentinel(page, 1, drop, 0);
  await page.evaluate(() => window.__BAC__!.advance(1));
  expect(await supplyDrop(page)).toMatchObject({ holder: 1, progress: 1 });
  await expectState(page, "red", "Red holding the crate · 5 s");
  await page.evaluate(() => window.__BAC__!.advance(98));
  expect(await supplyDrop(page)).toMatchObject({ holder: 1, progress: 99 });
  await expectState(page, "red", "Red holding the crate · 1 s");
  const blueCredits = (await state(page)).players[0].credits;
  await page.evaluate(() => window.__BAC__!.advance(1));
  const after = await state(page);
  expect(after.supplyDrop).toBeNull();
  expect(after.players[0].credits).toBe(blueCredits);
  await expect(alert).toHaveText("Red captured the supply crate");
  await expectOneLine(page);
  await page.screenshot({ path: info.outputPath("supply-red-captured.png") });
  expect(errors).toEqual([]);
});

test("a Red hold on a crate tile Blue has not explored reads as open, and its capture as claimed", async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  const alert = page.locator("#supply-alert");

  await start(page);
  await clearField(page);
  const { drop } = await untilAnnounced(page);
  expect({ tileX: drop.tileX, tileY: drop.tileY }).toEqual(FIRST_SITE);
  await advanceTo(page, drop.landTick + 1);
  await expectState(page, "neutral", "Supply crate open · expires 0:45");
  const open = await minimapRing(page, drop);

  // Blue's starting Sentinels were removed before they left the base, so
  // the crate's tile is still unexplored for Blue.
  const explored = async () => {
    const s = await state(page);
    return s.explored[0][drop.tileY * s.map.width + drop.tileX];
  };
  expect(await explored()).toBe(0);

  // Only Red holds: the true record says so, Blue's screen does not.
  await stageSentinel(page, 1, drop, 0);
  await page.evaluate(() => window.__BAC__!.advance(1));
  expect(await supplyDrop(page)).toMatchObject({ holder: 1, progress: 1 });
  await expectState(page, "neutral", "Supply crate open · expires 0:45");
  await page.evaluate(() => window.__BAC__!.advance(98));
  expect(await supplyDrop(page)).toMatchObject({ holder: 1, progress: 99 });
  // 899 - 99 = 800 ticks left: 40 s.
  await expectState(page, "neutral", "Supply crate open · expires 0:40");
  // The minimap ring still draws the open crate, not Red's progress arc.
  await expect
    .poll(async () => changedMinimap(open, await minimapRing(page, drop)))
    .toBeLessThan(MINIMAP_PIXELS);
  await page.screenshot({ path: info.outputPath("supply-hidden-red.png") });

  // Red is paid; Blue only learns that the crate was claimed.
  const credits = (await state(page)).players[0].credits;
  await page.evaluate(() => window.__BAC__!.advance(1));
  const after = await state(page);
  expect(after.supplyDrop).toBeNull();
  expect(after.players[0].credits).toBe(credits);
  expect(await explored()).toBe(0);
  await expect(alert).toHaveText("Supply crate claimed");
  await expect(alert).toHaveAttribute("data-state", "");
  await expectOneLine(page);
  await page.screenshot({ path: info.outputPath("supply-claimed.png") });
  expect(errors).toEqual([]);
});

test("an unclaimed crate counts down to expiry and the status says it expired", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const alert = page.locator("#supply-alert");
  await start(page);
  await clearField(page);

  // 20 ticks before expiry: 0:01 left, still open.
  await advanceTo(page, FIRST_LAND + LIFETIME - 20);
  expect(await supplyDrop(page)).toMatchObject({
    landTick: FIRST_LAND,
    holder: null,
  });
  await expectState(page, "neutral", "Supply crate open · expires 0:01");

  // The step processing the expiry tick clears it; nobody is paid.
  const credits = (await state(page)).players.map((p) => p.credits);
  await advanceTo(page, FIRST_LAND + LIFETIME + 1);
  const after = await state(page);
  expect(after.supplyDrop).toBeNull();
  expect(after.players.map((p) => p.credits)).toEqual(credits);
  await expect(alert).toHaveText("Supply crate expired");
  await expectOneLine(page);

  // The result stays for five seconds, then the line is empty again.
  await page.evaluate(() => window.__BAC__!.advance(100));
  await expect(alert).toHaveText("");
  await expect(alert).toHaveAttribute("data-state", "");
  expect(errors).toEqual([]);
});

test("on Copper Spring the first crate lands on its own shelf site and is captured there", async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const alert = page.locator("#supply-alert");

  // Copper Spring is chosen in the main menu. The seed is even, so the first
  // crate lands on Copper Spring's own first site (17,5) on the northern
  // shelf, not on a Verdant Divide tile.
  await page.goto("/?seed=2026");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await selectBattlefield(page, "copper-spring");
  await page.getByRole("button", { name: /^Start skirmish/ }).click();
  await page.waitForFunction(
    () => window.__BAC__!.snapshot().state.map.id === "copper-spring",
  );
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await pause(page);
  await clearField(page);
  await page.evaluate(() => window.__BAC__!.advance(1));
  const before = await minimapPixels(page, 17, 5);

  const { drop } = await untilAnnounced(page);
  expect(drop).toMatchObject({ tileX: 17, tileY: 5, landTick: FIRST_LAND });
  await expectState(page, "announced", /^Supply drop in 0:1\d$/);

  await advanceTo(page, drop.landTick + 1);
  await expectState(page, "neutral", "Supply crate open · expires 0:45");
  expect(
    changedMinimap(before, await minimapPixels(page, 17, 5)),
  ).toBeGreaterThan(MINIMAP_PIXELS);
  const clip = await frameSite(page, drop);
  await page.screenshot({ path: info.outputPath("copper-spring-crate.png") });
  expect(clip.width).toBeGreaterThan(0);

  await stageSentinel(page, 0, drop, 0);
  const credits = (await state(page)).players[0].credits;
  await page.evaluate(() => window.__BAC__!.advance(100));
  const after = await state(page);
  expect(after.supplyDrop).toBeNull();
  expect(after.players[0].credits).toBe(credits + REWARD);
  await expect(alert).toHaveText(`Supply captured: +${REWARD}`);
  expect(errors).toEqual([]);
});

/** Whether the minimap shows a near-white pixel within six pixels of a tile's centre. */
async function minimapHasWhite(page: Page, drop: Drop) {
  const pixels = await minimapPixels(page, drop.tileX, drop.tileY);
  for (let i = 0; i < pixels.length; i += 4)
    if (pixels[i]! > 240 && pixels[i + 1]! > 240 && pixels[i + 2]! > 240)
      return true;
  return false;
}

test("every second crate is a healing crate: named and marked from its announcement, it heals Blue's units instead of paying", async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  const alert = page.locator("#supply-alert");
  await start(page);
  await clearField(page);

  // The first crate pays credits: plain text, and no white cross on the
  // minimap.
  await advanceTo(page, FIRST_LAND + 1);
  const first = (await supplyDrop(page))!;
  await expectState(page, "neutral", "Supply crate open · expires 0:45");
  await expect.poll(() => minimapHasWhite(page, first)).toBe(false);

  // The second (#421) is a healing crate from its announcement on.
  const secondLand = FIRST_LAND + INTERVAL;
  await advanceTo(page, secondLand - NOTICE + 1);
  const drop = (await supplyDrop(page))!;
  expect(drop.landTick).toBe(secondLand);
  await expectState(page, "announced", "Healing drop in 0:15");
  await advanceTo(page, secondLand + 1);
  await expectState(page, "neutral", "Healing crate open · expires 0:45");
  await expect.poll(() => minimapHasWhite(page, drop)).toBe(true);
  await frameSite(page, drop);
  await page.screenshot({ path: info.outputPath("healing-crate.png") });

  // A wounded Blue Sentinel holds it for the full capture time.
  const id = await stageSentinel(page, 0, drop, 0);
  await page.evaluate(
    async ({ path, id }) => {
      const { view }: { view: typeof gameView } = await import(
        /* @vite-ignore */ path
      );
      const unit = view.state.entities.find((e) => e.id === id)!;
      unit.health = unit.maxHealth - 80;
    },
    { path: sessionPath, id },
  );
  await page.evaluate(() => window.__BAC__!.advance(1));
  await expectState(page, "blue", "Blue holding the healing crate · 5 s");
  const credits = (await state(page)).players[0].credits;
  await page.evaluate(() => window.__BAC__!.advance(99));
  const after = await state(page);
  expect(after.supplyDrop).toBeNull();
  expect(after.players[0].credits).toBe(credits);
  const unit = after.entities.find((e: { id: number }) => e.id === id)!;
  expect(unit.health).toBe(unit.maxHealth - 20);
  await expect(alert).toHaveText("Healing crate captured: +60 health nearby");
  await expectOneLine(page);
  expect(errors).toEqual([]);
});
