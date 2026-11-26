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

/** Old hit radius around the headquarters' position, in pixels at zoom 1. */
const HQ_RADIUS = 1650 * 0.04;

/** Screen pixels at zoom 1, relative to the headquarters' position. */
type Offset = { x: number; y: number };

/**
 * A point the current headquarters art draws above its position, outside the
 * old hit radius, and a point of open ground beside it at the same height:
 * pixel offsets at zoom 1, read from the very sheet the game draws and picks
 * with (`onSilhouette`, alpha above 128). The tank these cases used to click
 * at a fixed offset went away when the headquarters was redrawn as an army
 * base (#316); finding the point in the current art keeps the cases about
 * "a click on drawn art outside the radius", whatever the art (#501).
 */
async function headquartersArt(
  page: Page,
  owner: 0 | 1,
): Promise<{ drawn: Offset; beside: Offset } | null> {
  const hq = (await entities(page)).find(
    (e) => e.owner === owner && e.kind === "headquarters",
  )!;
  return page.evaluate(
    async ({ key, position, minimum }) => {
      const renderer = "/src/game/create-renderer.ts";
      const { battle } = await import(/* @vite-ignore */ renderer);
      type Sprite = {
        texture: { key: string };
        frame: { name: string };
        scene: {
          textures: {
            getPixelAlpha(
              x: number,
              y: number,
              key: string,
              frame: string,
            ): number | null;
          };
        };
        x: number;
        y: number;
        width: number;
        height: number;
        scaleX: number;
        scaleY: number;
        displayOriginX: number;
        displayOriginY: number;
      };
      const sprite = (battle.children.list as Partial<Sprite>[]).find(
        (o) => o.texture?.key === key,
      ) as Sprite | undefined;
      if (!sprite) return null;
      const alpha = (x: number, y: number) =>
        x < 0 || y < 0 || x >= sprite.width || y >= sprite.height
          ? 0
          : (sprite.scene.textures.getPixelAlpha(
              x,
              y,
              key,
              sprite.frame.name,
            ) ?? 0);
      // Frame pixel -> offset from the headquarters' position at zoom 1.
      const offset = (x: number, y: number) => ({
        x:
          sprite.x -
          position.x +
          (x + 0.5 - sprite.displayOriginX) * sprite.scaleX,
        y:
          sprite.y -
          position.y +
          (y + 0.5 - sprite.displayOriginY) * sprite.scaleY,
      });
      // Solid, not an edge: the pixel and a ring around it are opaque, so a
      // rounded screen position still lands on the art.
      const ring = 3;
      const solid = (x: number, y: number) => {
        for (let dy = -ring; dy <= ring; dy++)
          for (let dx = -ring; dx <= ring; dx++)
            if (alpha(x + dx, y + dy) < 250) return false;
        return true;
      };
      const clear = (x: number, y: number) => {
        for (let dy = -ring; dy <= ring; dy++)
          for (let dx = -ring; dx <= ring; dx++)
            if (alpha(x + dx, y + dy) > 0) return false;
        return true;
      };
      // Above the position, outside the radius with a margin, nearest the
      // vertical through the position: the art's middle, above the bunker.
      let drawn: { x: number; y: number } | null = null;
      let best = Infinity;
      for (let y = 0; y < sprite.height; y++)
        for (let x = 0; x < sprite.width; x++) {
          const at = offset(x, y);
          if (at.y >= 0 || Math.hypot(at.x, at.y) < minimum) continue;
          if (Math.abs(at.x) >= best || !solid(x, y)) continue;
          best = Math.abs(at.x);
          drawn = { x, y };
        }
      if (!drawn) return null;
      // Open ground on the same row, outward from the drawn point.
      for (let step = 1; step < sprite.width; step++)
        for (const x of [drawn.x - step, drawn.x + step]) {
          const at = offset(x, drawn.y);
          if (Math.hypot(at.x, at.y) >= minimum && clear(x, drawn.y))
            return { drawn: offset(drawn.x, drawn.y), beside: at };
        }
      return null;
    },
    {
      key: `headquarters-3d-${owner}`,
      position: { x: hq.x * 0.04, y: hq.y * 0.04 },
      minimum: HQ_RADIUS * 1.25,
    },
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
    // The headquarters: its position, a point on its walls above it, and a
    // point its art draws outside the hit radius around its position.
    const hq = await screen(page, PLAYER_HQ);
    const art = await headquartersArt(page, 0);
    expect(
      art,
      "the headquarters art reaches beyond its hit radius",
    ).not.toBeNull();
    const drawn = {
      x: hq.x + art!.drawn.x * scale,
      y: hq.y + art!.drawn.y * scale,
    };
    expect(Math.hypot(drawn.x - hq.x, drawn.y - hq.y)).toBeGreaterThan(
      HQ_RADIUS * scale,
    );
    for (const point of [hq, { x: hq.x, y: hq.y - 30 * scale }, drawn]) {
      await page.keyboard.press("Escape");
      await expect.poll(() => selected(page)).toEqual([]);
      await page.mouse.click(point.x, point.y);
      await expect.poll(() => selected(page)).toEqual([PLAYER_HQ]);
    }
    await expect(page.locator("#selection-title")).toHaveText("Headquarters");
    // Open ground beside that point, at the same height, still selects
    // nothing: only the drawn art extends the headquarters' target.
    const beside = {
      x: hq.x + art!.beside.x * scale,
      y: hq.y + art!.beside.y * scale,
    };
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
  // orders a harvest there. On the 72x48 battlefield no other field is in the
  // opening view (the nearest is 23 tiles from the headquarters), so bring
  // the nearest one into view with the minimap first, as a player would
  // (#501). The harvester stays selected.
  const current = (await entities(page)).find((e) => e.id === harvester.id)!
    .order.depositId;
  const home = (await entities(page)).find((e) => e.id === PLAYER_HQ)!;
  const world = (await state(page)).map;
  const target = world.deposits
    .filter((d) => d.id !== current && d.amount > 0)
    .sort(
      (a, b) =>
        Math.hypot(a.x - home.x, a.y - home.y) -
          Math.hypot(b.x - home.x, b.y - home.y) || a.id - b.id,
    )[0];
  expect(target, "another deposit with crystals exists").toBeTruthy();
  const minimap = page.locator("#minimap"),
    box = (await minimap.boundingBox())!;
  await minimap.click({
    position: {
      x: (target!.x / (world.width * 1000)) * box.width,
      y: (target!.y / (world.height * 1000)) * box.height,
    },
  });
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await expect
    .poll(async () => inView(page, await screenOf(page, target!)))
    .toBe(true);
  expect(await selected(page), "the harvester is still selected").toEqual([
    harvester.id,
  ]);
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
  test(`an attack click on the enemy headquarters' walls or drawn art targets it at ${name}`, async ({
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
    const art = await headquartersArt(page, 1);
    expect(
      art,
      "the enemy headquarters art reaches beyond its hit radius",
    ).not.toBeNull();
    const walls = { x: at.x + 20 * scale, y: at.y - 30 * scale },
      drawn = {
        x: at.x + art!.drawn.x * scale,
        y: at.y + art!.drawn.y * scale,
      };
    await page.screenshot({ path: testInfo.outputPath("drawn-enemy-hq.png") });
    const orders = () =>
      entities(page).then((list) =>
        list.filter((e) => mine.some((m) => m.id === e.id)).map((e) => e.order),
      );
    for (const point of [walls, drawn]) {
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
