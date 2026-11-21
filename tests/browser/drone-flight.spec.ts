import { expect, test, type Page } from "@playwright/test";
import type Phaser from "phaser";
import type { BattleScene } from "../../apps/web/src/game/BattleScene";
import type * as Session from "../../apps/web/src/game/session";
import { WORLD_TO_SCREEN } from "../../apps/web/src/rendering/metrics";
import { PRESENTATION } from "../../apps/web/src/art/presentation";

async function flight(page: Page, ticks = 0) {
  return page.evaluate(
    async ({ ticks, scale, hitRadius }) => {
      const renderer = "/src/game/create-renderer.ts";
      const session = "/src/game/session.ts";
      const { battle }: { battle: BattleScene } = await import(
        /* @vite-ignore */ renderer
      );
      const { view }: typeof Session = await import(/* @vite-ignore */ session);
      if (ticks) window.__BAC__!.advance(ticks);
      await new Promise<void>((done) =>
        battle.sys.game.events.once("postrender", done),
      );
      const drone = view.state.entities.find(
        (e) => e.kind === "anti-tank-drone" && e.owner === 0,
      )!;
      const body = battle.children.list.find(
        (child) =>
          (child as Phaser.GameObjects.Image).texture?.key ===
          "anti-tank-drone-3d-0",
      ) as Phaser.GameObjects.Image;
      const ground = battle.children.list.find(
        (child) => (child as Phaser.GameObjects.Graphics).depth === -0.5,
      ) as Phaser.GameObjects.Graphics;
      const lift = drone.y * scale - body.y;
      const groundScreen = window.__BAC__!.screenPoint(drone.id)!;
      const zoom = battle.cameras.main.zoom;
      // Pick a solid 3×3 patch outside the ground hit circle. A native click
      // here succeeds only if the raised, visible body participates in picking.
      let bodyPoint: { x: number; y: number } | undefined;
      for (let y = 1; y < body.frame.height - 1 && !bodyPoint; y++)
        for (let x = 1; x < body.frame.width - 1 && !bodyPoint; x++) {
          const dx = (x + 0.5 - body.displayOriginX) * body.scaleX;
          const dy = (y + 0.5 - body.displayOriginY) * body.scaleY - lift;
          if (Math.hypot(dx, dy) <= hitRadius * scale + 1) continue;
          if (
            [-1, 0, 1].every((oy) =>
              [-1, 0, 1].every(
                (ox) =>
                  (battle.textures.getPixelAlpha(
                    x + ox,
                    y + oy,
                    body.texture.key,
                    body.frame.name,
                  ) ?? 0) > 200,
              ),
            )
          )
            bodyPoint = {
              x: groundScreen.x + dx * zoom,
              y: groundScreen.y + dy * zoom,
            };
        }
      return {
        id: drone.id,
        x: drone.x,
        y: drone.y,
        lift,
        frame: Number(body.frame.name),
        bank: body.rotation,
        shadow: [...ground.commandBuffer],
        bodyPoint,
        bodyCenter: { x: groundScreen.x, y: groundScreen.y - lift * zoom },
        groundScreen,
      };
    },
    {
      ticks,
      scale: WORLD_TO_SCREEN,
      hitRadius: PRESENTATION["anti-tank-drone"].hitRadius,
    },
  );
}

test("the drone hovers above a fixed shadow and its raised body accepts native orders", async ({
  page,
}) => {
  test.setTimeout(70_000);
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hq.x, hq.y);
  await expect(page.locator("#selection-title")).toHaveText("Headquarters");
  await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { view }: typeof Session = await import(/* @vite-ignore */ path);
    // Skip the wait for starting income. The native production queue builds the drone.
    view.state.players[0].credits = 500;
  });
  await page.locator("#production-group-toggle-vehicles").click();
  await page.locator("#produce-anti-tank-drone").click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  const a = await flight(page, 280),
    b = await flight(page, 2);
  expect(a.id).toBe(b.id);
  expect(a.lift).toBeGreaterThan(8);
  expect(b.lift).not.toBe(a.lift);
  expect(b.frame % 16).toBe(a.frame % 16);
  expect(Math.floor(b.frame / 16)).not.toBe(Math.floor(a.frame / 16));
  expect(b.shadow.length).toBeGreaterThan(0);
  expect(b.shadow).toEqual(a.shadow);
  expect(await flight(page)).toEqual(b);
  // Turn on the same ground point to isolate the shadow from body rotation.
  await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { view }: typeof Session = await import(/* @vite-ignore */ path);
    view.state.entities.find(
      (e) => e.kind === "anti-tank-drone" && e.owner === 0,
    )!.facing += Math.PI;
  });
  const turned = await flight(page);
  expect(turned.frame % 16).toBe((b.frame + 8) % 16);
  expect(turned.shadow).toEqual(b.shadow);

  await page.emulateMedia({ reducedMotion: "reduce" });
  const steady = await flight(page, 3);
  expect(await flight(page, 3)).toEqual(steady);
  expect(steady.lift).toBeGreaterThan(8);
  expect(steady.bank).toBe(0);
  expect(steady.bodyPoint).toBeDefined();
  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
  const live = await flight(page);
  await page.mouse.click(live.bodyPoint!.x, live.bodyPoint!.y);
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected))
    .toEqual([steady.id]);
  // A box over the raised body also selects it without enclosing the ground point.
  await page.mouse.click(hq.x, hq.y);
  await expect(page.locator("#selection-title")).toHaveText("Headquarters");
  const { x, y } = live.bodyCenter;
  expect(live.groundScreen.y - y).toBeGreaterThan(2);
  await page.mouse.move(x - 8, y - 2);
  await page.mouse.down();
  await page.mouse.move(x + 8, y + 2, { steps: 4 });
  await page.mouse.up();
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected))
    .toEqual([steady.id]);
  // Native right-click to the south makes it turn, fly, and level out at rest.
  await page.mouse.click(steady.groundScreen.x, steady.groundScreen.y + 68, {
    button: "right",
  });
  await expect
    .poll(() =>
      page.evaluate(
        (id) =>
          window.__BAC__!.snapshot().state.entities.find((e) => e.id === id)!.y,
        steady.id,
      ),
    )
    .toBeGreaterThan(steady.y + 200);
  await page.getByRole("button", { name: /^Pause/ }).click();
  const arrived = await flight(page, 60);
  expect(arrived.frame % 16).toBe(4);
  expect(arrived.bank).toBe(0);
  expect(arrived.y).toBeGreaterThan(steady.y);

  await page.getByRole("button", { name: /^Resume/ }).click();
  await expect(page.locator("#paused-banner")).toBeHidden();
  await page.mouse.click(arrived.groundScreen.x + 280, arrived.groundScreen.y, {
    button: "right",
  });
  await expect
    .poll(() =>
      page.evaluate(
        (id) =>
          window.__BAC__!.snapshot().state.entities.find((e) => e.id === id)!.x,
        arrived.id,
      ),
    )
    .toBeGreaterThan(arrived.x);
  await page.keyboard.press("x");
  await expect
    .poll(() =>
      page.evaluate(
        (id) =>
          window.__BAC__!.snapshot().state.entities.find((e) => e.id === id)!
            .order.type,
        arrived.id,
      ),
    )
    .toBe("idle");
  await page.getByRole("button", { name: /^Pause/ }).click();
  const stopped = await flight(page, 2);
  expect(stopped.groundScreen.x).toBeLessThan(arrived.groundScreen.x + 265);
  expect(await flight(page, 12)).toEqual(stopped);
});
