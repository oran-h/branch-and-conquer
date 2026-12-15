import { expect, test } from "@playwright/test";
import { DEFINITIONS } from "../../packages/content/src/index";
import type { view as View } from "../../apps/web/src/game/session";
import { KEYBOARD_TEST_BUDGET, openGame } from "./keyboard-match";

type Ring = { range: number; x: number; y: number } | null;
const enemyRing = (page: import("@playwright/test").Page) =>
  page.evaluate(async () => {
    const path = "/src/rendering/range-rings.ts";
    const { drawnEnemyHoverRing } = await import(/* @vite-ignore */ path);
    return drawnEnemyHoverRing() as Ring;
  });

test("hovering an observed enemy shows its attack range and leaving hides it", async ({
  page,
}) => {
  test.setTimeout(KEYBOARD_TEST_BUDGET);
  const errors = await openGame(page);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await page.getByRole("button", { name: /^Pause/ }).click();

  // Stage an idle enemy Sentinel within friendly HQ vision, away from other
  // units. Pause holds the fixture still without disabling the renderer.
  const enemy = await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view }: { view: typeof View } = await import(
      /* @vite-ignore */ session
    );
    const hq = view.state.entities.find(
      (e) => e.owner === 0 && e.kind === "headquarters",
    )!;
    const unit = view.state.entities.find(
      (e) => e.owner === 1 && e.kind === "soldier",
    )!;
    unit.x = hq.x + 4500;
    unit.y = hq.y + 4000;
    unit.order = { type: "idle" };
    unit.movement!.path = [];
    return { id: unit.id, x: unit.x, y: unit.y };
  });
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  const where = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id),
    enemy.id,
  );
  expect(where).not.toBeNull();
  const bounds = await page.locator("#game canvas").boundingBox();
  expect(bounds).not.toBeNull();
  expect(where!.x).toBeGreaterThan(bounds!.x);
  expect(where!.x).toBeLessThan(bounds!.x + bounds!.width);
  expect(where!.y).toBeGreaterThan(bounds!.y);
  expect(where!.y).toBeLessThan(bounds!.y + bounds!.height);

  await page.mouse.move(where!.x, where!.y);
  await expect
    .poll(() => enemyRing(page))
    .toEqual({
      range: DEFINITIONS.soldier.weapon!.range,
      x: enemy.x,
      y: enemy.y,
    });
  // A pointer outside the battlefield must not leave a stale enemy ring.
  await page.mouse.move(5, 5);
  await expect.poll(() => enemyRing(page)).toBeNull();
  expect(errors).toEqual([]);
});

/**
 * Measure the same 5x5 fully opaque upper-hull patch used by tank.spec.ts.
 * It must be beyond the Tank's ground hit radius; nearby transparent ground
 * must not count as a hover. This measures the real rendered sheet, not a
 * guessed bounding box.
 */
test("enemy Tank upper hull is hoverable beyond its ground hit radius", async ({
  page,
}) => {
  test.setTimeout(120000);
  const errors = await openGame(page);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await page.getByRole("button", { name: /^Pause/ }).click();

  const tank = await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view }: { view: typeof View } = await import(
      /* @vite-ignore */ session
    );
    const hq = view.state.entities.find(
      (e) => e.owner === 0 && e.kind === "headquarters",
    )!;
    const soldier = view.state.entities.find(
      (e) => e.owner === 1 && e.kind === "soldier",
    )!;
    const unit = {
      ...structuredClone(soldier),
      id: view.state.nextId++,
      kind: "tank" as const,
      x: hq.x + 2500,
      y: hq.y + 4000,
      facing: Math.PI,
      order: { type: "idle" as const },
      movement: { path: [], pathGoal: "", blockedTicks: 0 },
      health: 450,
      maxHealth: 450,
    };
    view.state.entities.push(unit);
    return { id: unit.id, x: unit.x, y: unit.y };
  });

  const offsets = await page.evaluate(async (id) => {
    const renderer = "/src/game/create-renderer.ts";
    const art = "/src/art/units3d/index.ts";
    const session = "/src/game/session.ts";
    const { battle } = await import(/* @vite-ignore */ renderer);
    const units3d = await import(/* @vite-ignore */ art);
    const { view }: { view: typeof View } = await import(
      /* @vite-ignore */ session
    );
    const entity = view.state.entities.find((e) => e.id === id)!;
    const sheet = units3d.entitySheet(entity.kind);
    const key = units3d.sheetTexture(entity.kind, entity.owner);
    const frame = units3d.sheetFrame(entity.kind, entity.facing);
    const alpha = (x: number, y: number) =>
      battle.textures.getPixelAlpha(x, y, key, frame) ?? 0;
    const size = sheet.frame;
    const scale = sheet.displaySize / size;
    const ox = sheet.origin.x * size;
    const oy = sheet.origin.y * size;
    let top = size;
    for (let y = 0; y < size && top === size; y++)
      for (let x = 0; x < size; x++) if (alpha(x, y) > 0) top = y;
    for (let y = 2; y < size - 2; y++)
      for (let x = 2; x < size - 2; x++) {
        const dx = (x - ox) * scale;
        const dy = (y - oy) * scale;
        if (Math.hypot(dx, dy) / 0.04 <= 700) continue;
        let opaque = true;
        for (let yy = y - 2; yy <= y + 2; yy++)
          for (let xx = x - 2; xx <= x + 2; xx++)
            if (alpha(xx, yy) < 200) opaque = false;
        if (!opaque) continue;
        const groundY = Math.max(0, top - 8);
        return {
          hull: { dx, dy },
          ground: { dx, dy: (groundY - oy) * scale },
          groundAlpha: alpha(x, groundY),
          zoom: battle.cameras.main.zoom as number,
        };
      }
    return null;
  }, tank.id);
  expect(offsets, "opaque 5x5 hull outside Tank radius").not.toBeNull();
  expect(offsets!.groundAlpha).toBe(0);
  const center = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id),
    tank.id,
  );
  expect(center).not.toBeNull();
  const point = (offset: { dx: number; dy: number }) => ({
    x: center!.x + offset.dx * offsets!.zoom,
    y: center!.y + offset.dy * offsets!.zoom,
  });
  const hull = point(offsets!.hull);
  const ground = point(offsets!.ground);
  const bounds = await page.locator("#game canvas").boundingBox();
  expect(bounds).not.toBeNull();
  for (const position of [hull, ground]) {
    expect(position.x).toBeGreaterThan(bounds!.x);
    expect(position.x).toBeLessThan(bounds!.x + bounds!.width);
    expect(position.y).toBeGreaterThan(bounds!.y);
    expect(position.y).toBeLessThan(bounds!.y + bounds!.height);
  }

  await page.mouse.move(center!.x, center!.y);
  await expect
    .poll(() => enemyRing(page))
    .toEqual({
      range: DEFINITIONS.tank.weapon!.range,
      x: tank.x,
      y: tank.y,
    });
  await page.mouse.move(hull.x, hull.y);
  await expect
    .poll(() => enemyRing(page))
    .toEqual({
      range: DEFINITIONS.tank.weapon!.range,
      x: tank.x,
      y: tank.y,
    });
  await page.mouse.move(ground.x, ground.y);
  await expect.poll(() => enemyRing(page)).toBeNull();
  await page.mouse.move(5, 5);
  await expect.poll(() => enemyRing(page)).toBeNull();
  expect(errors).toEqual([]);
});
