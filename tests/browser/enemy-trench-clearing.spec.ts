import { expect, test } from "@playwright/test";
import type * as SessionModule from "../../apps/web/src/game/session";
import type { BattleScene } from "../../apps/web/src/game/BattleScene";

test("native Clear obstacle and right-click commands remove an enemy trench", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/?seed=42");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.locator("#home").click();
  await page.locator("#production-group-toggle-vehicles").click();
  await page.locator("#produce-bulldozer").click();
  await page.evaluate(() => window.__BAC__!.advance(110));

  // Stage a quiet, open site. The clearing orders below use real mouse input.
  const fixture = await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { view }: typeof SessionModule = await import(
      /* @vite-ignore */ path
    );
    const dozer = view.state.entities.find(
      (entity) => entity.kind === "bulldozer" && entity.owner === 0,
    )!;
    view.state.entities = view.state.entities.filter(
      (entity) => entity.kind === "headquarters" || entity.id === dozer.id,
    );
    // Prevent existing production from spawning new harvesters and unrelated
    // AI purchases from changing the balance during this clearing-only scenario.
    for (const entity of view.state.entities) entity.queue = [];
    view.state.commands = [];
    view.state.players[1].credits = 1;
    dozer.x = 12_500;
    dozer.y = 13_500;
    view.selected = [];
    view.state.trenches.push({ owner: 1, tileX: 13, tileY: 13 });
    window.__BAC__!.advance(1);
    return {
      id: dozer.id,
      width: view.state.map.width,
      height: view.state.map.height,
    };
  });
  const minimap = (await page.locator("#minimap").boundingBox())!;
  await page.mouse.click(
    minimap.x + (minimap.width * 13.5) / fixture.width,
    minimap.y + (minimap.height * 13.5) / fixture.height,
  );
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  const point = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    fixture.id,
  );
  await page.mouse.click(point.x, point.y);
  await expect(page.locator("#clear-obstacle")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.snapshot().selected))
    .toEqual([fixture.id]);
  const target = await page.evaluate(async (id) => {
    const path = "/src/game/create-renderer.ts";
    const { battle }: { battle: BattleScene } = await import(
      /* @vite-ignore */ path
    );
    const point = window.__BAC__!.screenPoint(id)!;
    return { x: point.x + 40 * battle.cameras.main.zoom, y: point.y };
  }, fixture.id);
  const credits = await page.evaluate(() =>
    window.__BAC__!.snapshot().state.players.map((player) => player.credits),
  );
  expect(credits[1]).toBe(1);

  for (const mode of ["button", "right-click"] as const) {
    if (mode === "button") {
      await page.locator("#clear-obstacle").click();
      await expect(page.locator("#message")).toContainText("enemy trench");
      await page.mouse.move(target.x, target.y);
      await page.screenshot({
        path: info.outputPath("enemy-trench-target.png"),
      });
      await page.mouse.click(target.x, target.y);
    } else {
      await page.evaluate(async () => {
        const path = "/src/game/session.ts";
        const { view }: typeof SessionModule = await import(
          /* @vite-ignore */ path
        );
        view.state.trenches.push({ owner: 1, tileX: 13, tileY: 13 });
      });
      await page.mouse.click(target.x, target.y, { button: "right" });
    }
    // Pause the real-time clock so the halfway assertion has a fixed tick.
    await page.locator("#pause").click();
    await page.evaluate(() => window.__BAC__!.advance(15));
    const working = await page.evaluate((id) => {
      const { state } = window.__BAC__!.snapshot();
      return {
        progress: state.entities.find((entity) => entity.id === id)!
          .clearProgress,
        trenches: state.trenches.length,
      };
    }, fixture.id);
    expect(working.progress).toBeGreaterThan(0);
    expect(working.progress).toBeLessThan(60);
    expect(working.trenches).toBe(1);
    await page.evaluate(() => window.__BAC__!.advance(60));
    await expect
      .poll(() =>
        page.evaluate(() => window.__BAC__!.snapshot().state.trenches),
      )
      .toEqual([]);
    await page.locator("#pause-resume").click();
  }
  expect(
    await page.evaluate(() =>
      window.__BAC__!.snapshot().state.players.map((player) => player.credits),
    ),
  ).toEqual(credits);
  await page.screenshot({ path: info.outputPath("enemy-trench-cleared.png") });
  expect(errors).toEqual([]);
});
