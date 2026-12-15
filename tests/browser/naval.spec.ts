import { expect, test, type Page } from "@playwright/test";
import { clickCanvasAt } from "./canvas-input";
import { resumeMatch } from "./match-controls";

async function tilePoint(page: Page, x: number, y: number) {
  return page.evaluate(
    ([x, y]) => {
      const game = window.__BAC__!;
      const state = game.snapshot().state;
      const hq = state.entities.find((entity) => entity.id === 1)!;
      const soldier = state.entities.find((entity) => entity.id === 3)!;
      const a = game.screenPoint(hq.id)!;
      const b = game.screenPoint(soldier.id)!;
      return {
        x:
          a.x + (((x! + 0.5) * 1000 - hq.x) * (b.x - a.x)) / (soldier.x - hq.x),
        y:
          a.y + (((y! + 0.5) * 1000 - hq.y) * (b.y - a.y)) / (soldier.y - hq.y),
      };
    },
    [x, y],
  );
}

test("Naval Warfare native economy, ship controls, actual finish and mode lifecycle", async ({
  page,
}, info) => {
  test.setTimeout(180000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  const difficulty = info.project.name === "large-desktop" ? "hard" : "normal";
  await page.locator(`#difficulty-${difficulty}`).click();
  const naval = page.locator("#mode-naval");
  await expect(naval).toBeEnabled();
  await expect(naval).toBeInViewport();
  await page.getByRole("radio", { name: /^Economy/ }).check();
  await naval.click();
  await expect(page.locator("#change-map")).toBeHidden();
  await expect(page.locator("#fixed-map-notice")).toBeVisible();
  await expect(page.locator("#selected-map-name")).toHaveText("Tidal Reach");
  await page.screenshot({ path: info.outputPath("naval-menu.png") });
  await page.locator("#start").click();
  expect(
    (await page.evaluate(() => window.__BAC__!.snapshot().state)).opening,
  ).toBeUndefined();
  await expect(page.locator("#operation-mode")).toHaveText("NAVAL WARFARE");
  await expect(page.locator("#operation-map")).toHaveText("TIDAL REACH");
  await expect(page.locator("#objective-detail")).toContainText(
    "Train Gunboats",
  );
  await expect(page.locator("#produce-tank")).toBeHidden();
  await expect(page.locator("#build-turret")).toBeHidden();
  await expect(page.locator("#build-tunnel")).toBeHidden();
  await page.locator("#production-group-toggle-support").click();
  await expect(page.locator("#produce-harvester")).toBeVisible();
  await expect(page.locator("#repeat-harvester")).toBeVisible();
  await expect(page.locator("#repeat-heavy-harvester")).toBeHidden();
  const hqAt = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await page.mouse.click(hqAt.x, hqAt.y);
  await page.keyboard.press("t");
  await expect(page.locator("#message")).toContainText(
    "unavailable in Naval Warfare",
  );
  await page.locator("#production-group-toggle-buildings").click();
  await page.locator("#build-port").click();
  const bank = await tilePoint(page, 18, 20);
  await page.mouse.move(bank.x, bank.y);
  await expect(page.locator("#message")).toContainText(
    "Left click to build the Port",
  );
  await page.mouse.click(bank.x, bank.y);
  await expect(page.locator("#message")).toHaveText("Port under construction.");
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.evaluate(() => window.__BAC__!.advance(1000));
  const first = await page.evaluate(() => window.__BAC__!.snapshot().state);
  const port = first.entities.find(
    (entity) => entity.owner === 0 && entity.kind === "port",
  )!;
  expect(port.construction).toBe(0);
  expect(first.players[0].gathered).toBeGreaterThan(0);
  const portAt = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    port.id,
  );
  await resumeMatch(page);
  await clickCanvasAt(page, portAt);
  await expect(page.locator("#production-title")).toHaveText("Port production");
  await expect(page.locator("#produce-soldier")).toBeHidden();
  await page.locator("#produce-gunboat").click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.evaluate(() => window.__BAC__!.advance(400));
  const ship = await page.evaluate(() =>
    window
      .__BAC__!.snapshot()
      .state.entities.find(
        (entity) => entity.owner === 0 && entity.kind === "gunboat",
      )!,
  );
  expect(ship).toBeDefined();
  const shipAt = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    ship.id,
  );
  await resumeMatch(page);
  await clickCanvasAt(page, shipAt);
  await expect(page.locator("#selection-title")).toHaveText("Gunboat");
  const water = await tilePoint(page, 25, 24);
  await page.mouse.click(water.x, water.y, { button: "right" });
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.evaluate(() => window.__BAC__!.advance(100));
  const moved = await page.evaluate(
    (id) =>
      window
        .__BAC__!.snapshot()
        .state.entities.find((entity) => entity.id === id)!,
    ship.id,
  );
  expect(moved.x).toBeGreaterThan(ship.x);
  await page.screenshot({ path: info.outputPath("naval-fleet.png") });
  const savedState = await page.evaluate(
    () => window.__BAC__!.snapshot().state,
  );
  await page.getByRole("button", { name: "Save and leave" }).click();
  await expect(
    page.getByRole("button", { name: /Continue saved match/ }),
  ).toContainText("Tidal Reach");
  await page.getByRole("button", { name: /Continue saved match/ }).click();
  await expect(page.locator("#paused-banner")).toBeVisible();
  expect(await page.evaluate(() => window.__BAC__!.snapshot().state)).toEqual(
    savedState,
  );
  await expect(page.locator("#operation-mode")).toHaveText("NAVAL WARFARE");
  await expect(page.locator("#restart-match")).toHaveText(
    "Restart Naval Warfare",
  );
  await page.screenshot({ path: info.outputPath("naval-continued.png") });
  const end = await page.evaluate(() => window.__BAC__!.advance(12000));
  expect(["blue", "red"]).toContain(end.outcome);
  expect(end.advanced).toBeLessThan(12000);
  await expect(page.locator("#result-screen")).toBeVisible();
  await expect(page.locator("#result-eyebrow")).toHaveText(
    "NAVAL WARFARE COMPLETE",
  );
  await expect(page.locator("#result-bests")).toBeHidden();
  await page.screenshot({
    path: info.outputPath("naval-result.png"),
    animations: "disabled",
  });
  await page.getByRole("button", { name: "Play again" }).click();
  const restarted = await page.evaluate(() => window.__BAC__!.snapshot().state);
  expect(restarted.mode).toBe("naval");
  expect(restarted.opening).toBeUndefined();
  expect(restarted.map.id).toBe("tidal-reach");
  expect(restarted.players[0].produced).toBe(0);
  await page.getByRole("button", { name: /^Pause/ }).click();
  await expect(page.locator("#restart-match")).toHaveText(
    "Restart Naval Warfare",
  );
  await page.locator("#restart-match").click();
  await page.locator("#restart-match").press("Enter");
  const pausedRestart = await page.evaluate(
    () => window.__BAC__!.snapshot().state,
  );
  expect(pausedRestart.mode).toBe("naval");
  expect(pausedRestart.difficulty).toBe(difficulty);
  expect(pausedRestart.map.id).toBe("tidal-reach");
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.locator("#pause-menu").click();
  await page.locator("#mode-skirmish").click();
  await page.locator("#start").click();
  await expect(page.locator("#operation-mode")).toHaveText("SKIRMISH");
  await expect(page.locator("#production-group-toggle-vehicles")).toBeVisible();
  expect(errors).toEqual([]);
});
