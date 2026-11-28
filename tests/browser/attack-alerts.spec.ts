import { expect, test } from "@playwright/test";
import type { view as gameView } from "../../apps/web/src/game/session";
import { restartFromPause } from "./match-controls";

test("a muted player can find a raided Harvester via the minimap and order a retreat", async ({
  page,
}, info) => {
  test.setTimeout(150000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.locator("#audio").click();
  await expect(page.locator("#audio")).toHaveAttribute("aria-pressed", "false");
  const canvas = page.locator("#game canvas");
  await canvas.hover();
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -200);
  await page.waitForFunction(async () => {
    const rendererPath = "/src/game/create-renderer.ts";
    const { battle } = await import(/* @vite-ignore */ rendererPath);
    return battle.cameras.main.zoom >= 1.5;
  });
  await page.locator("#home").click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  const raid = await page.evaluate(async () => {
    const modulePath = "/src/game/session.ts";
    const { view }: { view: typeof gameView } = await import(
      /* @vite-ignore */ modulePath
    );
    const state = view.state;
    const victim = state.entities.find(
      (e) => e.kind === "harvester" && e.owner === 0,
    )!;
    const shooter = state.entities.find(
      (e) => e.kind === "soldier" && e.owner === 1,
    )!;
    // Set up an off-screen raid on open terrain. The shot and all following
    // commands use normal match rules; no alert is injected.
    for (let ty = 3; ty < 9; ty++)
      for (let tx = 34; tx < 38; tx++) {
        if (
          [tx - 2, tx - 1, tx, tx + 1].some(
            (x) => state.map.terrain[ty * state.map.width + x] !== 0,
          )
        )
          continue;
        victim.x = tx * 1000 + 500;
        victim.y = ty * 1000 + 500;
        victim.order = { type: "idle" };
        victim.movement!.path = [];
        shooter.x = victim.x + 1500;
        shooter.y = victim.y;
        shooter.order = { type: "attack", targetId: victim.id };
        shooter.movement!.path = [];
        shooter.weapon!.nextAttack = state.tick;
        const hq = window.__BAC__!.screenPoint(1)!;
        const before = window.__BAC__!.screenPoint(victim.id)!;
        window.__BAC__!.advance(1);
        return {
          id: victim.id,
          tx,
          ty,
          width: state.map.width,
          height: state.map.height,
          hq,
          before,
        };
      }
    throw new Error("Missing open raid site");
  });
  const field = await canvas.boundingBox();
  expect(
    raid.before.x < field!.x ||
      raid.before.x >= field!.x + field!.width ||
      raid.before.y < field!.y ||
      raid.before.y >= field!.y + field!.height,
  ).toBe(true);
  const status = page.locator("#attack-alert");
  await expect(status).toHaveText(
    `Harvester under attack · ${raid.tx + 1}, ${raid.ty + 1}`,
  );
  expect(await page.evaluate(() => window.__BAC__!.screenPoint(1))).toEqual(
    raid.hq,
  );
  await page.screenshot({ path: info.outputPath("off-screen-raid.png") });
  const minimap = page.locator("#minimap"),
    box = await minimap.boundingBox();
  await minimap.click({
    position: {
      x: ((raid.tx + 0.5) / raid.width) * box!.width,
      y: ((raid.ty + 0.5) / raid.height) * box!.height,
    },
  });
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  const victim = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    raid.id,
  );
  await page.mouse.click(victim.x, victim.y);
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected))
    .toEqual([raid.id]);
  await page.mouse.click(victim.x - 80, victim.y, { button: "right" });
  await expect
    .poll(() =>
      page.evaluate((id) => {
        const unit = window
          .__BAC__!.snapshot()
          .state.entities.find((e) => e.id === id);
        return (
          unit &&
          unit.health > 0 &&
          unit.health < unit.maxHealth &&
          unit.order.type === "move"
        );
      }, raid.id),
    )
    .toBe(true);
  await expect(page.locator("#message")).toHaveText("Order acknowledged.");
  await page.getByRole("button", { name: /^Pause/ }).click();
  await restartFromPause(page);
  await expect(status).toBeEmpty();
  expect(errors).toEqual([]);
});
