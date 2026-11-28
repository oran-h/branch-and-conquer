import { expect, test } from "@playwright/test";
import { resolve } from "node:path";
import type * as Session from "../../apps/web/src/game/session";
import type * as Simulation from "../../packages/simulation/src";

test("native drone orders hit nearby infantry and preserve the single-target tank strike", async ({
  page,
}) => {
  test.setTimeout(75_000);
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  // Stage a small squad on camera. Delay ordinary rifle shots and Medic healing
  // so every health or shield change below belongs to this one drone.
  const simulation = `/@fs/${resolve("packages/simulation/src/index.ts").replaceAll("\\", "/")}`;
  const ids = await page.evaluate(async (path) => {
    const session = "/src/game/session.ts";
    const { view }: typeof Session = await import(/* @vite-ignore */ session);
    const { spawnEntity, headquarters, walkable }: typeof Simulation =
      await import(/* @vite-ignore */ path);
    const hq = headquarters(view.state, 0)!;
    const add = (
      kind: Parameters<typeof spawnEntity>[1],
      owner: 0 | 1,
      dx: number,
      dy: number,
    ) => {
      const x = hq.x + dx,
        y = hq.y + dy;
      if (!walkable(view.state, Math.floor(x / 1000), Math.floor(y / 1000)))
        throw new Error(`Drone fixture placement is blocked at ${x},${y}`);
      return spawnEntity(view.state, kind, owner, { x, y }).id;
    };
    const units = {
      drone: add("anti-tank-drone", 0, 4000, 1000),
      secondDrone: add("anti-tank-drone", 0, 5000, 0),
      target: add("soldier", 1, 7000, 1000),
      sameTile: add("soldier", 1, 7350, 1200),
      nextTile: add("shielded-sentinel", 1, 6580, 1580),
      diagonal: add("medic", 1, 7560, 1560),
      fourth: add("soldier", 1, 8050, 1970),
      outside: add("soldier", 1, 9000, 1000),
      friendly: add("soldier", 0, 6650, 800),
      tank: add("tank", 1, 7700, 600),
    };
    for (const e of view.state.entities) {
      if (e.weapon) e.weapon.nextAttack = view.state.tick + 5000;
      e.nextHealTick = view.state.tick + 5000;
    }
    return units;
  }, simulation);
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  const point = (id: number) =>
    page.evaluate((id) => window.__BAC__!.screenPoint(id)!, id);
  const strike = async (droneId: number, targetId: number) => {
    const from = await point(droneId),
      to = await point(targetId);
    const canvas = await page.locator("#game canvas").boundingBox();
    expect(canvas).not.toBeNull();
    for (const { x, y } of [from, to]) {
      expect(x).toBeGreaterThan(canvas!.x);
      expect(y).toBeGreaterThan(canvas!.y);
      expect(x).toBeLessThan(canvas!.x + canvas!.width);
      expect(y).toBeLessThan(canvas!.y + canvas!.height);
    }
    await page.mouse.click(from.x, from.y);
    await expect
      .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected))
      .toEqual([droneId]);
    await page.mouse.click(to.x, to.y, { button: "right" });
    // Use normal simulation steps after the native input. A heavily loaded
    // software renderer can take several wall-clock seconds to draw a short flight.
    await expect
      .poll(() =>
        page.evaluate((id) => {
          window.__BAC__!.advance(40);
          return window
            .__BAC__!.snapshot()
            .state.entities.some((e) => e.id === id);
        }, droneId),
      )
      .toBe(false);
  };
  await strike(ids.drone, ids.target);
  const units = await page.evaluate(
    () => window.__BAC__!.snapshot().state.entities,
  );
  const unit = (id: number) => units.find((e) => e.id === id)!;
  const primary = unit(ids.target);
  expect(primary.health).toBe(
    primary.maxHealth - Math.ceil(primary.maxHealth * 0.75),
  );
  for (const id of [ids.sameTile, ids.diagonal]) {
    const e = unit(id);
    expect(e.health).toBe(e.maxHealth - Math.ceil(e.maxHealth * 0.5));
  }
  const shielded = unit(ids.nextTile);
  expect(shielded.health).toBe(shielded.maxHealth);
  expect(shielded.shield).toBe(
    shielded.maxShield - Math.ceil(shielded.maxHealth * 0.5),
  );
  for (const id of [ids.fourth, ids.outside, ids.friendly, ids.tank]) {
    const e = unit(id);
    expect(e.health).toBe(e.maxHealth);
  }

  // A second, native order on the Tank must leave the already-wounded
  // infantry alone, even with foot soldiers immediately beside the Tank.
  await strike(ids.secondDrone, ids.tank);
  const afterTank = await page.evaluate(
    () => window.__BAC__!.snapshot().state.entities,
  );
  const damagedTank = afterTank.find((e) => e.id === ids.tank)!;
  expect(damagedTank.health).toBe(
    damagedTank.maxHealth - Math.ceil(damagedTank.maxHealth * 0.5),
  );
  for (const id of [ids.target, ids.sameTile, ids.nextTile, ids.diagonal]) {
    const e = afterTank.find((e) => e.id === id)!;
    expect([e.health, e.shield]).toEqual([unit(id).health, unit(id).shield]);
  }
});
