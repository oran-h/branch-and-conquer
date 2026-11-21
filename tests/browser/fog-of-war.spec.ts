import { expect, test, type Page } from "@playwright/test";

const ENEMY_HQ = 6;
/** World units per tile. */
const TILE = 1000;

type Point = { x: number; y: number };

const snapshot = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot());

async function start(page: Page) {
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
}

/** Centres the camera on a world point with a native minimap click. */
async function focus(page: Page, world: Point) {
  const { map } = (await snapshot(page)).state;
  const minimap = page.locator("#minimap"),
    box = (await minimap.boundingBox())!;
  await minimap.click({
    position: {
      x: (world.x / (map.width * TILE)) * box.width,
      y: (world.y / (map.height * TILE)) * box.height,
    },
  });
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
}

/** The screen point of a world point, from the drawn camera. */
async function screenOf(page: Page, world: Point): Promise<Point> {
  return page.evaluate(
    ([x, y]) => {
      const bac = window.__BAC__!,
        state = bac.snapshot().state;
      // Two entities give the current world-to-screen transform: the first
      // and the drawn one farthest from it across, so a unit passing above
      // or below it cannot make the scale divide by a tiny distance.
      const a = state.entities[0]!;
      const b = state.entities
        .filter((e) => e.id !== a.id && bac.screenPoint(e.id))
        .sort((p, q) => Math.abs(q.x - a.x) - Math.abs(p.x - a.x))[0]!;
      const pa = bac.screenPoint(a.id)!,
        pb = bac.screenPoint(b.id)!;
      const scale = (pb.x - pa.x) / (b.x - a.x);
      return { x: pa.x + (x! - a.x) * scale, y: pa.y + (y! - a.y) * scale };
    },
    [world.x, world.y] as const,
  );
}

/**
 * Whether the shroud's clouds are drawn at a screen point: their blue-grey,
 * which neither grass (green), rock (warm grey) nor water (strong blue) has.
 */
async function shroudAt(page: Page, point: Point): Promise<boolean> {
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
      return (
        b! > r! + 8 && b! >= g! && b! - g! < 25 && b! - r! < 40 && g! < 175
      );
    },
    [...png],
  );
}

/** Whether the minimap draws a tile as unexplored. */
async function minimapShroud(page: Page, tileX: number, tileY: number) {
  return page.evaluate(
    ([x, y]) => {
      const canvas = document.querySelector<HTMLCanvasElement>("#minimap")!;
      const perTile = canvas.width / window.__BAC__!.snapshot().state.map.width;
      const [r, g, b] = canvas
        .getContext("2d")!
        .getImageData((x! + 0.5) * perTile, (y! + 0.5) * perTile, 1, 1).data;
      // The minimap's shroud is the clouds' darkest shade, #3e4652.
      return (
        Math.abs(r! - 0x3e) < 6 &&
        Math.abs(g! - 0x46) < 6 &&
        Math.abs(b! - 0x52) < 6
      );
    },
    [tileX, tileY] as const,
  );
}

const tileCentre = (x: number, y: number): Point => ({
  x: x * TILE + TILE / 2,
  y: y * TILE + TILE / 2,
});

test("the enemy base starts under the shroud and cannot be targeted", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await start(page);
  const { state } = await snapshot(page);
  const enemyHq = state.entities.find((e) => e.id === ENEMY_HQ)!;
  expect(enemyHq.owner).toBe(1);
  const hqTile = {
    x: Math.floor(enemyHq.x / TILE),
    y: Math.floor(enemyHq.y / TILE),
  };
  expect(state.explored[0][hqTile.y * state.map.width + hqTile.x]).toBe(0);

  await page.getByRole("button", { name: "Select combat units" }).click();
  await expect.poll(async () => (await snapshot(page)).selected.length).toBe(3);
  await focus(page, enemyHq);
  const at = (await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id),
    ENEMY_HQ,
  ))!;
  // The battlefield and the minimap both show unexplored ground there.
  expect(await shroudAt(page, at), "the field is shrouded").toBe(true);
  expect(await minimapShroud(page, hqTile.x, hqTile.y)).toBe(true);
  // A right-click on the hidden headquarters is an order to that ground,
  // not an attack on something the player cannot see.
  await page.mouse.click(at.x, at.y, { button: "right" });
  await expect
    .poll(async () =>
      (await snapshot(page)).state.entities
        .filter((e) => e.owner === 0 && e.kind === "soldier")
        .map((e) => e.order.type),
    )
    .toEqual(["move", "move", "move"]);
  expect(errors).toEqual([]);
});

/** Right-clicks a world point with the selected units, then pauses. */
async function orderTo(page: Page, world: Point) {
  await focus(page, world);
  const at = await screenOf(page, world);
  await page.mouse.click(at.x, at.y, { button: "right" });
  await expect
    .poll(async () =>
      (await snapshot(page)).state.entities
        .filter((e) => e.owner === 0 && e.kind === "soldier")
        .every(
          (e) =>
            e.order.type === "move" &&
            Math.abs(e.order.destination.x - world.x) < 1500 &&
            Math.abs(e.order.destination.y - world.y) < 1500,
        ),
    )
    .toBe(true);
  await page.getByRole("button", { name: /^Pause/ }).click();
  await expect(page.getByRole("button", { name: /^Resume/ })).toBeVisible();
}

/** Resumes, so the pause card no longer covers the battlefield. */
async function resume(page: Page) {
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.getByRole("button", { name: /^Pause/ })).toBeVisible();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
}

test("scouting reveals ground on the field and the minimap, and it stays revealed", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await start(page);
  const { state } = await snapshot(page);
  const ahead = tileCentre(20, 14),
    index = 14 * state.map.width + 20;
  expect(state.explored[0][index]).toBe(0);

  await page.getByRole("button", { name: "Select combat units" }).click();
  await expect.poll(async () => (await snapshot(page)).selected.length).toBe(3);
  await focus(page, ahead);
  expect(await shroudAt(page, await screenOf(page, ahead))).toBe(true);
  expect(await minimapShroud(page, 20, 14)).toBe(true);

  // Native orders; synthetic time while paused covers the walk.
  await orderTo(page, ahead);
  await page.evaluate(() => window.__BAC__!.advance(400));
  expect((await snapshot(page)).state.explored[0][index]).toBe(1);
  await resume(page);
  await expect
    .poll(async () => shroudAt(page, await screenOf(page, ahead)))
    .toBe(false);
  await expect.poll(() => minimapShroud(page, 20, 14)).toBe(false);

  // Back home, the ground they saw stays revealed.
  await orderTo(page, tileCentre(8, 13));
  await page.evaluate(() => window.__BAC__!.advance(400));
  await resume(page);
  await focus(page, ahead);
  const home = (await snapshot(page)).state.entities.filter(
    (e) => e.owner === 0 && e.kind === "soldier",
  );
  for (const e of home) expect(Math.abs(e.x - ahead.x)).toBeGreaterThan(8000);
  expect(await shroudAt(page, await screenOf(page, ahead))).toBe(false);
  expect(await minimapShroud(page, 20, 14)).toBe(false);
  expect(errors).toEqual([]);
});

/** The far crystal field north of the map's centre, unexplored at start. */
// Crystal field 3 on the 72×48 map (#137); the test checks it is there.
const FIELD = { id: 3, tileX: 32, tileY: 24 };

/**
 * Staged exploration, not gameplay: marks blue's explored tiles around the
 * crystal field, all within three tiles of it, and either leaves the field's
 * own tile unexplored (a shroud edge right at the field) or explores it too.
 */
async function exploreAroundField(page: Page, includeField: boolean) {
  await page.evaluate(
    async ([fx, fy, include]) => {
      const session = "/src/game/session.ts";
      const { view } = (await import(/* @vite-ignore */ session)) as {
        view: { state: { explored: number[][]; map: { width: number } } };
      };
      const { width } = view.state.map;
      for (let y = fy! - 3; y <= fy! + 3; y++)
        for (let x = fx! - 3; x <= fx! + 3; x++)
          if (include || x !== fx || y !== fy)
            view.state.explored[0]![y * width + x] = 1;
      // Let two frames render the change before anything is measured.
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
    },
    [FIELD.tileX, FIELD.tileY, includeField] as const,
  );
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
}

/** Bright crystal-green pixels drawn around the field, from a screenshot. */
async function fieldCrystals(page: Page): Promise<number> {
  const centre = await screenOf(page, tileCentre(FIELD.tileX, FIELD.tileY)),
    edge = await screenOf(page, tileCentre(FIELD.tileX + 1, FIELD.tileY));
  // Three tiles wide and high around the field: its tile and every neighbour.
  const tile = edge.x - centre.x;
  const png = await page.screenshot({
    clip: {
      x: Math.round(centre.x - 1.5 * tile),
      y: Math.round(centre.y - 1.5 * tile),
      width: Math.round(3 * tile),
      height: Math.round(3 * tile),
    },
  });
  return page.evaluate(
    async (data) => {
      const image = await createImageBitmap(
        new Blob([new Uint8Array(data)], { type: "image/png" }),
      );
      const context = new OffscreenCanvas(image.width, image.height).getContext(
        "2d",
      )!;
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, image.width, image.height).data;
      let count = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        const r = pixels[i]!,
          g = pixels[i + 1]!,
          b = pixels[i + 2]!;
        // Crystal highlights: pale green brighter than any grass. The meadow
        // ground (#220) peaks near g = 168; at least 90% of a drawn field's
        // crystal pixels are above 180.
        if (g > 175 && g > r + 15 && g > b + 50) count++;
      }
      return count;
    },
    [...png],
  );
}

/** Selects a blue Harvester with a native click on it. */
async function selectHarvester(page: Page): Promise<number> {
  const harvester = (await snapshot(page)).state.entities.find(
    (e) => e.owner === 0 && e.kind === "harvester",
  )!;
  await focus(page, harvester);
  const at = (await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id),
    harvester.id,
  ))!;
  await page.mouse.click(at.x, at.y);
  await expect
    .poll(async () => (await snapshot(page)).selected)
    .toEqual([harvester.id]);
  return harvester.id;
}

/** The Harvester's current order. */
const orderOf = async (page: Page, harvesterId: number) =>
  (await snapshot(page)).state.entities.find((e) => e.id === harvesterId)!
    .order;

/**
 * Right-clicks the field's centre and waits until the Harvester's order is
 * `expected`'s type: the match keeps running, so a fixed tick count could
 * read the order before the click's command has been applied.
 */
async function rightClickField(
  page: Page,
  harvesterId: number,
  expected: "move" | "harvest",
) {
  const field = tileCentre(FIELD.tileX, FIELD.tileY);
  await focus(page, field);
  const at = await screenOf(page, field);
  await page.mouse.click(at.x, at.y, { button: "right" });
  await expect
    .poll(async () => (await orderOf(page, harvesterId)).type)
    .toBe(expected);
  return orderOf(page, harvesterId);
}

test("a crystal field at the shroud edge stays wholly hidden until discovered", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await start(page);
  const { state } = await snapshot(page);
  const deposit = state.map.deposits.find((d) => d.id === FIELD.id)!;
  expect(deposit).toMatchObject(tileCentre(FIELD.tileX, FIELD.tileY));
  expect(state.explored[0][FIELD.tileY * state.map.width + FIELD.tileX]).toBe(
    0,
  );

  // Every neighbouring tile explored, the field's own tile not. Its crystals
  // reach onto those neighbours, and none of them may show there.
  await exploreAroundField(page, false);
  await focus(page, tileCentre(FIELD.tileX, FIELD.tileY));
  expect(await fieldCrystals(page), "no crystal peeks out").toBeLessThan(10);
  expect(await minimapShroud(page, FIELD.tileX, FIELD.tileY)).toBe(true);
  // A Harvester's right-click there is a move, not a harvest order.
  const harvester = await selectHarvester(page);
  expect((await rightClickField(page, harvester, "move")).type).toBe("move");
  // Stop it at once, so it is not standing on the field by the next click.
  await page.keyboard.press("x");
  await expect
    .poll(async () => (await orderOf(page, harvester)).type)
    .toBe("idle");

  // Discovered: the whole field appears on the battlefield and the minimap,
  // and the same right-click now sends the Harvester to harvest it.
  await exploreAroundField(page, true);
  await focus(page, tileCentre(FIELD.tileX, FIELD.tileY));
  await expect
    .poll(() => fieldCrystals(page), { message: "the field is drawn" })
    .toBeGreaterThan(300);
  await expect
    .poll(() => minimapShroud(page, FIELD.tileX, FIELD.tileY))
    .toBe(false);
  expect(await rightClickField(page, harvester, "harvest")).toMatchObject({
    type: "harvest",
    depositId: FIELD.id,
  });
  expect(errors).toEqual([]);
});

test("the whole battlefield is revealed once the match ends", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await start(page);
  await page.getByRole("button", { name: /^Pause/ }).click();
  const enemyHq = (await snapshot(page)).state.entities.find(
    (e) => e.id === ENEMY_HQ,
  )!;
  const hqTile = {
    x: Math.floor(enemyHq.x / TILE),
    y: Math.floor(enemyHq.y / TILE),
  };
  expect(await minimapShroud(page, hqTile.x, hqTile.y)).toBe(true);
  // Staged outcome: Blue's headquarters is set to zero health, so the next
  // tick decides the match as its destruction in combat would.
  await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ session);
    view.state.entities.find(
      (e: { owner: number; kind: string }) =>
        e.owner === 0 && e.kind === "headquarters",
    ).health = 0;
  });
  await page.evaluate(() => window.__BAC__!.advance(1));
  await page
    .locator("#result-screen")
    .getByRole("button", { name: "Inspect battlefield" })
    .click();
  // The enemy base, never explored, is drawn on the field and the minimap.
  await focus(page, enemyHq);
  const at = (await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id),
    ENEMY_HQ,
  ))!;
  expect(at).not.toBeNull();
  await expect.poll(() => shroudAt(page, at)).toBe(false);
  await expect.poll(() => minimapShroud(page, hqTile.x, hqTile.y)).toBe(false);
  expect(errors).toEqual([]);
});

test("both battlefields draw the same clouds over unexplored ground", async ({
  page,
}) => {
  for (const id of ["verdant-divide", "copper-spring"]) {
    await page.goto("/");
    await page
      .getByRole("combobox", { name: "Battlefield", exact: true })
      .selectOption(id);
    await page.getByRole("button", { name: /^Start skirmish/ }).click();
    await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
    await page.waitForFunction(() => window.__BAC__!.viewDrawn());
    const { state } = await snapshot(page);
    expect(state.map.id ?? "verdant-divide").toBe(id);
    const at = (owner: number) => {
      const hq = state.entities.find(
        (e) => e.owner === owner && e.kind === "headquarters",
      )!;
      return { x: Math.floor(hq.x / TILE), y: Math.floor(hq.y / TILE) };
    };
    // The enemy base lies deep under clouds, on the field and the minimap.
    const enemy = at(1);
    await focus(page, tileCentre(enemy.x, enemy.y));
    expect(
      await shroudAt(page, await screenOf(page, tileCentre(enemy.x, enemy.y))),
    ).toBe(true);
    expect(await minimapShroud(page, enemy.x, enemy.y)).toBe(true);
    // The home base is explored and clear.
    const home = at(0);
    expect(await minimapShroud(page, home.x, home.y)).toBe(false);
  }
});
