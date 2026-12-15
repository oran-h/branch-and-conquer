import { expect, test, type Page } from "@playwright/test";
import { exploreBattlefield } from "./fog";

const PLAYER_HQ = 1;

type Entity = {
  id: number;
  x: number;
  y: number;
  owner: number;
  kind: string;
  order: { type: string; targetId?: number; destination?: object };
};

const state = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().state);
const entities = async (page: Page) =>
  (await state(page)).entities as unknown as Entity[];
const selected = (page: Page) =>
  page.evaluate(() => window.__BAC__!.snapshot().selected);
const screen = async (page: Page, id: number) =>
  (await page.evaluate((id) => window.__BAC__!.screenPoint(id), id))!;
const advance = (page: Page, ticks: number) =>
  page.evaluate((ticks) => window.__BAC__!.advance(ticks), ticks);

/** Current camera zoom, from how far apart two entities are drawn. */
async function zoom(page: Page, id: number): Promise<number> {
  const all = await entities(page),
    hq = all.find((e) => e.id === PLAYER_HQ)!,
    other = all.find((e) => e.id === id)!;
  const a = await screen(page, hq.id),
    b = await screen(page, other.id);
  return (
    Math.hypot(a.x - b.x, a.y - b.y) /
    (Math.hypot(hq.x - other.x, hq.y - other.y) * 0.04)
  );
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
 * Waits until the current camera transform has been drawn (the shared
 * `__BAC__.viewDrawn()` readiness hook from #76/#98), so a click aims at
 * what is on screen.
 */
async function drawn(page: Page) {
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
}

/** Moves the camera over a world point with the minimap, as a player would. */
async function look(page: Page, point: { x: number; y: number }) {
  const map = (await state(page)).map,
    minimap = page.locator("#minimap"),
    box = (await minimap.boundingBox())!;
  await minimap.click({
    position: {
      x: (point.x / (map.width * 1000)) * box.width,
      y: (point.y / (map.height * 1000)) * box.height,
    },
  });
  await drawn(page);
}

/**
 * Screen points on a tank as it is drawn now: the centre of the topmost
 * fully opaque 5×5 patch of its current sprite frame that lies outside the
 * 700-unit hit radius (its upper hull), and a transparent point of open
 * ground just above the sprite. Measured from the loaded sheet itself.
 */
async function hullPoints(page: Page, id: number) {
  const measured = await page.evaluate(async (id) => {
    const [renderer, art, session] = [
      "/src/game/create-renderer.ts",
      "/src/art/units3d/index.ts",
      "/src/game/session.ts",
    ];
    const { battle } = await import(/* @vite-ignore */ renderer);
    const units3d = await import(/* @vite-ignore */ art);
    const { view } = await import(/* @vite-ignore */ session);
    const entity = view.state.entities.find((e: { id: number }) => e.id === id);
    const sheet = units3d.entitySheet(entity.kind);
    const key = units3d.sheetTexture(entity.kind, entity.owner);
    const frame = units3d.sheetFrame(entity.kind, entity.facing);
    const alpha = (x: number, y: number) =>
      battle.textures.getPixelAlpha(x, y, key, frame) ?? 0;
    const size = sheet.frame,
      scale = sheet.displaySize / size,
      ox = sheet.origin.x * size,
      oy = sheet.origin.y * size;
    const offset = (x: number, y: number) => ({
      dx: (x - ox) * scale,
      dy: (y - oy) * scale,
    });
    const solid = (cx: number, cy: number) => {
      for (let y = cy - 2; y <= cy + 2; y++)
        for (let x = cx - 2; x <= cx + 2; x++)
          if (alpha(x, y) < 200) return false;
      return true;
    };
    let top = size;
    for (let y = 0; y < size && top === size; y++)
      for (let x = 0; x < size; x++) if (alpha(x, y) > 0) top = y;
    for (let y = 2; y < size - 2; y++)
      for (let x = 2; x < size - 2; x++) {
        const at = offset(x, y);
        if (Math.hypot(at.dx, at.dy) / 0.04 > 700 && solid(x, y)) {
          const ground = offset(x, Math.max(0, top - 8));
          return {
            hull: at,
            ground,
            groundAlpha: alpha(x, Math.max(0, top - 8)),
            zoom: battle.cameras.main.zoom as number,
          };
        }
      }
    return null;
  }, id);
  expect(
    measured,
    "an opaque upper-hull patch outside the hit radius",
  ).not.toBeNull();
  const { hull, ground, groundAlpha, zoom } = measured!;
  expect(groundAlpha).toBe(0);
  const at = await screen(page, id);
  return {
    hull: { x: at.x + hull.dx * zoom, y: at.y + hull.dy * zoom },
    ground: { x: at.x + ground.dx * zoom, y: at.y + ground.dy * zoom },
  };
}

/** Changes the zoom with the wheel over an entity and checks it changed. */
async function zoomBy(page: Page, steps: number, id: number) {
  if (!steps) return;
  const was = await zoom(page, id),
    at = await screen(page, id);
  await page.mouse.move(at.x, at.y);
  for (let i = 0; i < Math.abs(steps); i++)
    await page.mouse.wheel(0, steps > 0 ? 200 : -200);
  if (steps > 0)
    await expect.poll(() => zoom(page, id)).toBeLessThan(was * 0.75);
  else await expect.poll(() => zoom(page, id)).toBeGreaterThan(was * 1.2);
  await drawn(page);
}

/**
 * Labelled fixture: makes entity `id` stand idle on an open tile near
 * `prefer`, clear of terrain, deposits and other units, and returns it.
 * With `kind`, it instead adds a new idle unit of that kind for the same
 * owner, built like the simulation's spawnEntity, and places that one.
 * Only positions, orders and that added unit change; rules are unchanged.
 */
async function standOnOpenGround(
  page: Page,
  id: number,
  prefer: { x: number; y: number },
  kind?: string,
) {
  return page.evaluate(
    async ({ id, prefer, kind }) => {
      const session = "/src/game/session.ts";
      const { view } = await import(/* @vite-ignore */ session);
      const s = view.state;
      const template = s.entities.find((e: { id: number }) => e.id === id);
      let entity = template;
      if (kind) {
        // A new unit (the enemy tank): a fresh entity, so its sprite is
        // created with that kind's sheet. Movement state is reset as in
        // spawnEntity: the template may be walking (e.g. to a supply crate),
        // and its heading would pick a different sprite frame.
        entity = {
          ...structuredClone(template),
          id: s.nextId++,
          kind,
          health: 450,
          maxHealth: 450,
          weapon: { nextAttack: 0 },
          // spawnEntity's starting facing, not the template's: red's first
          // Sentinel may be out scouting and facing any direction.
          facing: template.owner === 0 ? 0 : Math.PI,
          movement: { path: [], pathGoal: "", blockedTicks: 0 },
        };
        s.entities.push(entity);
      }
      const clear = (tx: number, ty: number) => {
        const cx = tx * 1000 + 500,
          cy = ty * 1000 + 500;
        for (let y = ty - 1; y <= ty + 1; y++)
          for (let x = tx - 1; x <= tx + 1; x++)
            if (
              x < 0 ||
              y < 0 ||
              x >= s.map.width ||
              y >= s.map.height ||
              s.map.terrain[y * s.map.width + x] !== 0
            )
              return false;
        return (
          !s.map.deposits.some(
            (d: { x: number; y: number }) =>
              Math.hypot(d.x - cx, d.y - cy) < 3000,
          ) &&
          !s.entities.some(
            (e: { id: number; x: number; y: number }) =>
              e.id !== id &&
              e.id !== entity.id &&
              Math.hypot(e.x - cx, e.y - cy) < 3500,
          )
        );
      };
      for (let r = 0; r < 12; r++)
        for (let dy = -r; dy <= r; dy++)
          for (let dx = -r; dx <= r; dx++) {
            const tx = prefer.x + dx,
              ty = prefer.y + dy;
            if (Math.max(Math.abs(dx), Math.abs(dy)) === r && clear(tx, ty)) {
              entity.x = tx * 1000 + 500;
              entity.y = ty * 1000 + 500;
              entity.order = { type: "idle" };
              entity.movement!.path = [];
              return { id: entity.id as number, x: entity.x, y: entity.y };
            }
          }
      throw new Error("no open tile");
    },
    { id, prefer, kind },
  );
}

test("produces a Tank from the command panel, selects it at three zoom levels, and orders an attack", async ({
  page,
}) => {
  // Several single clicks, each after a drawn frame and followed by a poll.
  test.setTimeout(240000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
  // The attack below targets the enemy headquarters by id, which is refused
  // on unexplored ground; this case tests the Tank, not scouting (see fog.ts).
  await exploreBattlefield(page);

  // The button shows the tank's cost and build time, and is affordable at the
  // start (360 credits).
  await page.locator("#production-group-toggle-vehicles").click();
  const button = page.locator("#produce-tank");
  await expect(button).toContainText("Tank");
  await expect(button).toContainText("15 sec");
  await expect(button).toContainText("◆ 300");
  await expect(button).toBeEnabled();
  await button.click();
  await expect(page.locator("#credits")).toHaveText("60");
  await expect(button).toBeDisabled();
  await expect(page.locator("#unavailable-tank")).toHaveText(
    "Not enough credits.",
  );
  await expect(page.locator("#queue")).toContainText("Tank");

  // Pause, then step through the build time in exact ticks.
  await page.getByRole("button", { name: /^Pause/ }).click();
  const before = new Set((await entities(page)).map((e) => e.id));
  await advance(page, 320);
  const tank = (await entities(page)).find(
    (e) => !before.has(e.id) && e.owner === 0,
  )!;
  expect(tank.kind).toBe("tank");
  expect(tank.order.type).toBe("attack-move");

  // Fixture: stop it on open ground, so each click aims at a still target.
  const parked = await standOnOpenGround(page, tank.id, { x: 11, y: 9 });
  // Resume (the battlefield ignores clicks while paused), then select it with
  // one click on its position at the starting zoom, zoomed out and zoomed in.
  await page.getByRole("button", { name: /^Resume/ }).click();
  await look(page, parked);
  for (const steps of [0, 4, -7]) {
    await zoomBy(page, steps, tank.id);
    await page.keyboard.press("Escape");
    await expect.poll(() => selected(page)).toEqual([]);
    const at = await screen(page, tank.id);
    await page.mouse.click(at.x, at.y);
    await expect.poll(() => selected(page)).toEqual([tank.id]);
    await expect(page.locator("#selection-title")).toHaveText("Tank");
  }

  // Selected alone, it shows its baked portrait and no mine action: mines
  // stay a Sentinel-only order.
  await expect(page.locator("#place-mine")).toBeHidden();
  await expect
    .poll(() =>
      page
        .locator("#portrait")
        .evaluate((canvas: HTMLCanvasElement) => canvas.width),
    )
    .toBe(96);

  // A control group recalls it like any other unit.
  await page.keyboard.press("Shift+1");
  await page.keyboard.press("Escape");
  await expect.poll(() => selected(page)).toEqual([]);
  await page.keyboard.press("1");
  await expect.poll(() => selected(page)).toEqual([tank.id]);

  // Bring the enemy base into view with the minimap and attack it once.
  const enemyHq = (await entities(page)).find(
    (e) => e.owner === 1 && e.kind === "headquarters",
  )!;
  await look(page, enemyHq);
  expect(await inView(page, await screen(page, enemyHq.id))).toBe(true);
  const at = await screen(page, enemyHq.id);
  await page.mouse.click(at.x, at.y, { button: "right" });
  await expect
    .poll(
      async () => (await entities(page)).find((e) => e.id === tank.id)!.order,
    )
    .toEqual({ type: "attack", targetId: enemyHq.id });
  expect(errors).toEqual([]);
});

for (const [name, steps] of [
  ["the starting zoom", 0],
  ["a zoomed-out view", 4],
  ["a zoomed-in view", -3],
] as const)
  test(`a single click on a tank's upper hull selects or targets it, and the ground above does not, at ${name}`, async ({
    page,
  }) => {
    test.setTimeout(180000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/");
    await page.waitForFunction(() => !!window.__BAC__?.screenPoint(1));
    await page.getByRole("button", { name: "Start skirmish" }).click();
    await page.waitForFunction(() => window.__BAC__!.snapshot().state.tick > 2);
    // The red tank stands on ground blue has not explored, where the shroud
    // would cover the measured pixels; this case tests clicks (see fog.ts).
    await exploreBattlefield(page);
    await page.getByRole("button", { name: /^Pause/ }).click();

    // Labelled fixture: a blue tank and a red tank standing idle on open
    // ground, far apart. The blue one is produced through the panel; the red
    // one is added, since the opponent decides its own production.
    const before = new Set((await entities(page)).map((e) => e.id));
    await page.evaluate(async () => {
      const session = "/src/game/session.ts";
      const { view } = await import(/* @vite-ignore */ session);
      view.state.players[0].credits = 1000;
    });
    await page.getByRole("button", { name: /^Resume/ }).click();
    await page.locator("#production-group-toggle-vehicles").click();
    await page.locator("#produce-tank").click();
    await page.getByRole("button", { name: /^Pause/ }).click();
    await advance(page, 320);
    const blueId = (await entities(page)).find(
      (e) => !before.has(e.id) && e.owner === 0 && e.kind === "tank",
    )!.id;
    const template = (await entities(page)).find(
      (e) => e.owner === 1 && e.kind === "soldier",
    )!.id;
    const blue = await standOnOpenGround(page, blueId, { x: 11, y: 9 });
    const red = await standOnOpenGround(
      page,
      template,
      { x: 27, y: 9 },
      "tank",
    );
    const redId = red.id;
    await page.getByRole("button", { name: /^Resume/ }).click();

    // Own tank: one left click on its upper hull selects it; one on the open
    // ground just above it selects nothing.
    await look(page, blue);
    await zoomBy(page, steps, blueId);
    let points = await hullPoints(page, blueId);
    expect(await inView(page, points.ground)).toBe(true);
    await page.keyboard.press("Escape");
    await expect.poll(() => selected(page)).toEqual([]);
    await page.mouse.click(points.hull.x, points.hull.y);
    await expect.poll(() => selected(page)).toEqual([blueId]);
    await page.mouse.click(points.ground.x, points.ground.y);
    await expect.poll(() => selected(page)).toEqual([]);

    // Enemy tank: with the blue tank selected, one right click on the red
    // tank's upper hull orders an attack on it; after a stop, one right click
    // on the ground above it orders a move instead.
    const at = await screen(page, blueId);
    await page.mouse.click(at.x, at.y);
    await expect.poll(() => selected(page)).toEqual([blueId]);
    await look(page, red);
    points = await hullPoints(page, redId);
    expect(await inView(page, points.ground)).toBe(true);
    const order = async () =>
      (await entities(page)).find((e) => e.id === blueId)!.order;
    await page.mouse.click(points.hull.x, points.hull.y, { button: "right" });
    await expect.poll(order).toEqual({ type: "attack", targetId: redId });
    await page.keyboard.press("x");
    await expect.poll(async () => (await order()).type).toBe("idle");
    await page.mouse.click(points.ground.x, points.ground.y, {
      button: "right",
    });
    await expect.poll(async () => (await order()).type).toBe("move");
    expect(errors).toEqual([]);
  });
