import { expect, test, type Page } from "@playwright/test";
import type Phaser from "phaser";
import type * as Session from "../../apps/web/src/game/session";
import type * as Simulation from "../../packages/simulation/src/index";
import type { BattleScene } from "../../apps/web/src/game/BattleScene";
import { clickCanvasAt } from "./canvas-input";

async function previewColors(page: Page) {
  return page.evaluate(async () => {
    const path = "/src/game/create-renderer.ts";
    const { battle }: { battle: BattleScene } = await import(
      /* @vite-ignore */ path
    );
    const overlay = battle.children.list.find(
      (child) => (child as Phaser.GameObjects.Graphics).depth === 10000,
    ) as Phaser.GameObjects.Graphics;
    return {
      invalid: overlay.commandBuffer.includes(0xf0786c),
      valid: overlay.commandBuffer.includes(0x82e09b),
    };
  });
}

for (const mode of ["aim", "right-click"] as const)
  test(`scan-only trench preview and ${mode} agree with permanent exploration`, async ({
    page,
  }, info) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.clock.install();
    await page.goto("/?seed=42");
    await page.getByRole("button", { name: "Start skirmish" }).click();
    await page.waitForFunction(() => window.__BAC__?.viewDrawn());
    const fixture = await page.evaluate(async (path) => {
      const session = "/src/game/session.ts";
      const { view }: typeof Session = await import(/* @vite-ignore */ session);
      const { spawnEntity }: typeof Simulation = await import(
        /* @vite-ignore */ path
      );
      const state = view.state;
      state.entities = state.entities.filter(
        (unit) => unit.kind === "headquarters",
      );
      for (const unit of state.entities) unit.queue = [];
      state.commands = [];
      state.players[0].credits = 1000;
      state.players[1].credits = 1;
      state.explored[0].fill(0);
      state.trenches = [{ owner: 1, tileX: 13, tileY: 13 }];
      const dozer = spawnEntity(state, "bulldozer", 0, {
        x: 13_500,
        y: 20_500,
      });
      view.selected = [];
      view.practice = true;
      window.__BAC__!.advance(1);
      return { id: dozer.id, width: state.map.width, height: state.map.height };
    }, `/@fs${process.cwd()}/packages/simulation/src/index.ts`);
    const minimap = (await page.locator("#minimap").boundingBox())!;
    await page.mouse.click(
      minimap.x + (minimap.width * 13.5) / fixture.width,
      minimap.y + (minimap.height * 17.5) / fixture.height,
    );
    await page.waitForFunction(() => window.__BAC__!.viewDrawn());
    const dozerAt = await page.evaluate(
      (id) => window.__BAC__!.screenPoint(id)!,
      fixture.id,
    );
    await clickCanvasAt(page, dozerAt);
    await expect(page.locator("#clear-obstacle")).toBeVisible();

    // Hold browser time so the real five-second scan cannot expire while
    // screenshots/input are captured on slower machines. Native input remains
    // enabled; explicit clock advances still run the ordinary game loop.
    await page.clock.pauseAt(
      new Date(await page.evaluate(() => Date.now() + 50)),
    );
    await page.evaluate(async (path) => {
      const session = "/src/game/session.ts";
      const { view }: typeof Session = await import(/* @vite-ignore */ session);
      const { submitCommand }: typeof Simulation = await import(
        /* @vite-ignore */ path
      );
      const hq = view.state.entities.find(
        (unit) => unit.kind === "headquarters" && unit.owner === 0,
      )!;
      const result = submitCommand(view.state, {
        type: "scan",
        playerId: 0,
        tick: view.state.tick,
        headquartersId: hq.id,
      });
      if (!result.ok) throw new Error(result.reason);
      window.__BAC__!.advance(1);
    }, `/@fs${process.cwd()}/packages/simulation/src/index.ts`);
    await page.clock.runFor(100);
    const target = await page.evaluate(async (id) => {
      const path = "/src/game/create-renderer.ts";
      const { battle }: { battle: BattleScene } = await import(
        /* @vite-ignore */ path
      );
      const at = window.__BAC__!.screenPoint(id)!;
      return { x: at.x, y: at.y - 7 * 40 * battle.cameras.main.zoom };
    }, fixture.id);
    const status = () =>
      page.evaluate((id) => {
        const { state } = window.__BAC__!.snapshot();
        return {
          scan: (state.players[0].scanUntil ?? 0) > state.tick,
          explored: state.explored[0][13 * state.map.width + 13],
          order: state.entities.find((unit) => unit.id === id)!.order.type,
          trenches: state.trenches.length,
        };
      }, fixture.id);
    expect(await status()).toMatchObject({
      scan: true,
      explored: 0,
      order: "idle",
      trenches: 1,
    });
    await page.keyboard.press("c");
    await page.mouse.move(target.x, target.y);
    await page.clock.runFor(100);
    expect(await previewColors(page)).toEqual({ invalid: true, valid: false });
    await page.screenshot({ path: info.outputPath(`scan-only-${mode}.png`) });
    if (mode === "right-click") await page.keyboard.press("Escape");
    await clickCanvasAt(
      page,
      target,
      mode === "right-click" ? { button: "right" } : undefined,
    );
    await page.evaluate(() => window.__BAC__!.advance(1));
    await page.clock.runFor(100);
    expect(await status()).toMatchObject({
      scan: true,
      explored: 0,
      order: mode === "aim" ? "idle" : "move",
      trenches: 1,
    });
    if (mode === "aim") {
      expect(await page.locator("#message").textContent()).toContain(
        "Choose a rock obstacle or enemy trench",
      );
      await page.keyboard.press("Escape");
    } else {
      expect(await page.locator("#message").textContent()).toBe(
        "Order acknowledged.",
      );
    }

    // Positive control: the same trench becomes permanently explored through
    // ordinary Bulldozer vision, without expiring or replacing the scan.
    await page.evaluate(async (id) => {
      const session = "/src/game/session.ts";
      const { view }: typeof Session = await import(/* @vite-ignore */ session);
      const dozer = view.state.entities.find((unit) => unit.id === id)!;
      dozer.x = 13_500;
      dozer.y = 14_500;
      dozer.order = { type: "idle" };
      dozer.movement!.path = [];
      dozer.movement!.pathGoal = "";
      window.__BAC__!.advance(1);
    }, fixture.id);
    await page.clock.runFor(100);
    expect(await status()).toMatchObject({ scan: true, explored: 1 });
    await page.keyboard.press("c");
    await page.mouse.move(target.x, target.y);
    await page.clock.runFor(100);
    expect(await previewColors(page)).toEqual({ invalid: false, valid: true });
    await page.screenshot({ path: info.outputPath(`explored-${mode}.png`) });
    if (mode === "right-click") await page.keyboard.press("Escape");
    await clickCanvasAt(
      page,
      target,
      mode === "right-click" ? { button: "right" } : undefined,
    );
    await page.evaluate(() => window.__BAC__!.advance(61));
    await page.clock.runFor(100);
    expect((await status()).trenches).toBe(0);
    expect(errors).toEqual([]);
  });
