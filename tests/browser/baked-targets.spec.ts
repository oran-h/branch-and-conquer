import { expect, test, type Page } from "@playwright/test";
import { exploreBattlefield } from "./fog";

const PLAYER_HQ = 1;

type Entity = {
  id: number;
  x: number;
  y: number;
  owner: number;
  kind: string;
  order: { type: string; depositId?: number; targetId?: number };
};

const state = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);
const entities = async (page: Page) =>
  (await state(page)).entities as unknown as Entity[];
const selected = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().selected);
const screen = async (page: Page, id: number) =>
  (await page.evaluate((id) => window.__BAC__!.screenPoint(id), id))!;

/** Current camera zoom, from how far apart two entities are drawn. */
async function zoom(page: Page): Promise<number> {
  const all = await entities(page),
    hq = all.find((e) => e.id === PLAYER_HQ)!,
    other = all.find((e) => e.owner === 0 && e.kind === "soldier")!;
  const a = await screen(page, hq.id),
    b = await screen(page, other.id);
  return (a.x - b.x) / ((hq.x - other.x) * 0.04);
}

/** Screen position of any battlefield point, measured from the headquarters. */
async function screenOf(page: Page, point: { x: number; y: number }) {
  const hq = (await entities(page)).find((e) => e.id === PLAYER_HQ)!,
    at = await screen(page, hq.id),
    scale = 0.04 * (await zoom(page));
  return {
    x: at.x + (point.x - hq.x) * scale,
    y: at.y + (point.y - hq.y) * scale,
  };
}

async function start(page: Page) {
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
}

async function inView(page: Page, point: { x: number; y: number }) {
  const game = (await page.locator("#game").boundingBox())!;
  return (
    point.x > game.x + 20 &&
    point.x < game.x + game.width - 20 &&
    point.y > game.y + 20 &&
    point.y < game.y + game.height - 20
  );
}

/**
 * A point on the middle of the tank that rises above the headquarters (below
 * its health bar), and a point
 * of open ground beside it at the same height: screen pixels from the
 * headquarters' position at zoom 1, measured from the baked sheet.
 */
const HQ_TANK = { x: 30, y: -95 },
  BESIDE_TANK = { x: -30, y: -95 };
/** Old hit radius around the headquarters' position, in pixels at zoom 1. */
const HQ_RADIUS = 1650 * 0.04;

/** True when the game draws a grey, tank-colored pixel at a screen point. */
async function greyAt(page: Page, point: { x: number; y: number }) {
  const png = await page.screenshot({
    clip: {
      x: Math.round(point.x),
      y: Math.round(point.y),
      width: 1,
      height: 1,
    },
  });
  return page.evaluate(
    async (data) => {
      const image = await createImageBitmap(
        new Blob([new Uint8Array(data)], { type: "image/png" }),
      );
      const context = new OffscreenCanvas(1, 1).getContext("2d")!;
      context.drawImage(image, 0, 0);
      const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
      return r! > 110 && Math.abs(r! - g!) < 25 && Math.abs(g! - b!) < 25;
    },
    [...png],
  );
}

/** Zooms with the wheel over an entity and checks the zoom really changed. */
async function zoomBy(page: Page, wheelSteps: number, over: number) {
  if (!wheelSteps) return;
  const before = await zoom(page),
    at = await screen(page, over);
  await page.mouse.move(at.x, at.y);
  for (let i = 0; i < Math.abs(wheelSteps); i++)
    await page.mouse.wheel(0, wheelSteps > 0 ? 200 : -200);
  if (wheelSteps > 0)
    await expect.poll(() => zoom(page)).toBeLessThan(before * 0.75);
  else await expect.poll(() => zoom(page)).toBeGreaterThan(before * 1.2);
  await expect
    .poll(() => zoom(page))
    .toBeCloseTo(
      before * (wheelSteps > 0 ? 0.9 : 1.1) ** Math.abs(wheelSteps),
      5,
    );
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
}

const ZOOMS = [
  ["the starting zoom", 0],
  ["a zoomed-out view", 4],
  ["a zoomed-in view", -3],
] as const;

/**
 * One scenario per zoom level, each with its own time budget and an explicit
 * check that the camera really is farther out or closer in than at the start.
 * Each wheel step changes the zoom by a tenth.
 */
for (const [name, wheelSteps] of ZOOMS)
  test(`selects the baked headquarters and harvester at ${name}`, async ({
    page,
  }) => {
    // Several real clicks, each followed by a polled check.
    test.setTimeout(120000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await start(page);
    const all = await entities(page),
      harvester = all.find((e) => e.owner === 0 && e.kind === "harvester")!;

    await zoomBy(page, wheelSteps, PLAYER_HQ);
    const scale = await zoom(page);
    // The headquarters: its position, a point on its walls above it, and the
    // tank on top, which is outside the hit radius around its position.
    const hq = await screen(page, PLAYER_HQ);
    const tank = { x: hq.x + HQ_TANK.x * scale, y: hq.y + HQ_TANK.y * scale };
    expect(Math.hypot(tank.x - hq.x, tank.y - hq.y)).toBeGreaterThan(
      HQ_RADIUS * scale,
    );
    expect(await greyAt(page, tank), "the tank is drawn there").toBe(true);
    for (const point of [hq, { x: hq.x, y: hq.y - 30 * scale }, tank]) {
      await page.keyboard.press("Escape");
      await expect.poll(() => selected(page)).toEqual([]);
      await page.mouse.click(point.x, point.y);
      await expect.poll(() => selected(page)).toEqual([PLAYER_HQ]);
    }
    await expect(page.locator("#selection-title")).toHaveText("Headquarters");
    // Open ground beside the tank, at the same height, still selects nothing.
    const beside = {
      x: hq.x + BESIDE_TANK.x * scale,
      y: hq.y + BESIDE_TANK.y * scale,
    };
    expect(await greyAt(page, beside), "ground beside the tank").toBe(false);
    await page.mouse.click(beside.x, beside.y);
    await expect.poll(() => selected(page)).toEqual([]);
    // The harvester moves, so read its position right before the click.
    await page.keyboard.press("Escape");
    await expect
      .poll(async () => {
        const at = await screen(page, harvester.id);
        await page.mouse.click(at.x, at.y);
        return selected(page);
      })
      .toEqual([harvester.id]);
    await expect(page.locator("#selection-title")).toHaveText("Harvester");
    expect(errors).toEqual([]);
  });

test("a right-click on another deposit's baked crystals orders a harvest there", async ({
  page,
}) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await start(page);
  // Staged: the other crystal fields start unexplored (see `fog.ts`).
  await exploreBattlefield(page);
  const harvester = (await entities(page)).find(
    (e) => e.owner === 0 && e.kind === "harvester",
  )!;
  await expect
    .poll(async () => {
      const at = await screen(page, harvester.id);
      await page.mouse.click(at.x, at.y);
      return selected(page);
    })
    .toEqual([harvester.id]);

  // With the harvester selected, a right-click on another deposit's crystals
  // orders a harvest there.
  const current = (await entities(page)).find((e) => e.id === harvester.id)!
    .order.depositId;
  let target: { id: number; x: number; y: number } | undefined;
  for (const deposit of (await state(page)).map.deposits)
    if (
      deposit.id !== current &&
      deposit.amount > 0 &&
      (await inView(page, await screenOf(page, deposit)))
    )
      target ??= deposit;
  expect(target, "another deposit is visible").toBeTruthy();
  const at = await screenOf(page, target!);
  await page.mouse.click(at.x, at.y, { button: "right" });
  await expect
    .poll(
      async () =>
        (await entities(page)).find((e) => e.id === harvester.id)!.order,
    )
    .toMatchObject({ type: "harvest", depositId: target!.id });
  expect(errors).toEqual([]);
});

for (const [name, wheelSteps] of ZOOMS)
  test(`an attack click on the enemy headquarters' walls or tank targets it at ${name}`, async ({
    page,
  }, testInfo) => {
    // Several real clicks, each followed by a polled check.
    test.setTimeout(180000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await start(page);
    // Staged: the enemy base starts unexplored (see `fog.ts`).
    await exploreBattlefield(page);
    const all = await entities(page),
      mine = all.filter((e) => e.owner === 0 && e.kind === "soldier"),
      enemyHq = all.find((e) => e.owner === 1 && e.kind === "headquarters")!;
    await page.getByRole("button", { name: "Select combat units" }).click();
    await expect
      .poll(async () => (await selected(page)).sort())
      .toEqual(mine.map((e) => e.id).sort());

    // Bring the enemy base into view with the minimap, as a player would.
    const map = (await state(page)).map;
    const minimap = page.locator("#minimap"),
      box = (await minimap.boundingBox())!;
    await minimap.click({
      position: {
        x: (enemyHq.x / (map.width * 1000)) * box.width,
        y: (enemyHq.y / (map.height * 1000)) * box.height,
      },
    });
    await page.waitForFunction(() => window.__BAC__!.viewDrawn());
    await expect
      .poll(async () => inView(page, await screen(page, enemyHq.id)))
      .toBe(true);
    await zoomBy(page, wheelSteps, enemyHq.id);
    const at = await screen(page, enemyHq.id),
      scale = await zoom(page);
    const walls = { x: at.x + 20 * scale, y: at.y - 30 * scale },
      tank = { x: at.x + HQ_TANK.x * scale, y: at.y + HQ_TANK.y * scale };
    expect(await greyAt(page, tank), "the tank is drawn there").toBe(true);
    await page.screenshot({ path: testInfo.outputPath("drawn-enemy-hq.png") });
    const orders = () =>
      entities(page).then((list) =>
        list.filter((e) => mine.some((m) => m.id === e.id)).map((e) => e.order),
      );
    for (const point of [walls, tank]) {
      // Stop, so each click's attack order is new.
      await page.keyboard.press("x");
      await expect
        .poll(async () => (await orders()).every((o) => o.type !== "attack"))
        .toBe(true);
      await page.mouse.click(point.x, point.y, { button: "right" });
      await expect
        .poll(orders)
        .toEqual(mine.map(() => ({ type: "attack", targetId: enemyHq.id })));
    }
    expect(errors).toEqual([]);
  });
