import { expect, test, type Page } from "@playwright/test";
import { clickCanvasAt } from "./canvas-input";
import { resumeMatch } from "./match-controls";

async function tilePoint(page: Page, x: number, y: number) {
  return page.evaluate(
    ([x, y]) => {
      const game = window.__BAC__!;
      const state = game.snapshot().state;
      const hq = state.entities.find((e) => e.id === 1)!;
      const sentinel = state.entities.find((e) => e.id === 3)!;
      const a = game.screenPoint(hq.id)!;
      const b = game.screenPoint(sentinel.id)!;
      return {
        x:
          a.x +
          (((x! + 0.5) * 1000 - hq.x) * (b.x - a.x)) / (sentinel.x - hq.x),
        y:
          a.y +
          (((y! + 0.5) * 1000 - hq.y) * (b.y - a.y)) / (sentinel.y - hq.y),
      };
    },
    [x, y],
  );
}

test("Naval Port trains a Sentinel Jet Ski and Warship through native controls, moves both and resumes their save", async ({
  page,
}, info) => {
  test.setTimeout(180000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.locator("#mode-naval").click();
  await page.locator("#start").click();
  await expect(page.locator("#operation-mode")).toHaveText("NAVAL WARFARE");
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ session);
    view.state.players[0].credits = 3000;
  });
  await page.locator("#production-group-toggle-buildings").click();
  await page.locator("#build-port").click();
  const bank = await tilePoint(page, 18, 20);
  await page.mouse.click(bank.x, bank.y);
  await expect(page.locator("#message")).toHaveText("Port under construction.");
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.evaluate(() => window.__BAC__!.advance(400));
  const port = await page.evaluate(() =>
    window
      .__BAC__!.snapshot()
      .state.entities.find((e) => e.owner === 0 && e.kind === "port")!,
  );
  expect(port.construction).toBe(0);
  await resumeMatch(page);
  await clickCanvasAt(
    page,
    await page.evaluate((id) => window.__BAC__!.screenPoint(id)!, port.id),
  );
  await expect(page.locator("#production-title")).toHaveText("Port production");
  const viewport = (await page
    .locator("#production-group-body-ships")
    .boundingBox())!;
  await expect(page.locator("#produce-jet-ski")).toBeEnabled();
  await expect(page.locator("#produce-warship")).toBeEnabled();
  for (const [kind, name, ticks, destination] of [
    ["jet-ski", "Sentinel Jet Ski", 200, [25, 24]],
    ["warship", "Warship", 520, [24, 22]],
  ] as const) {
    await page.locator(`#produce-${kind}`).click();
    await page.getByRole("button", { name: /^Pause/ }).click();
    await page.evaluate((ticks) => window.__BAC__!.advance(ticks), ticks);
    const { ship, at } = await page.evaluate((kind) => {
      const game = window.__BAC__!;
      const ship = game
        .snapshot()
        .state.entities.find((e) => e.owner === 0 && e.kind === kind)!;
      return { ship, at: ship ? game.screenPoint(ship.id)! : null };
    }, kind);
    expect(ship).toBeDefined();
    await resumeMatch(page);
    await clickCanvasAt(page, at!);
    await expect(page.locator("#selection-title")).toHaveText(name);
    const geometry = await page.evaluate(() => {
      const production = document
        .querySelector(".production-panel")!
        .getBoundingClientRect();
      const queue = document.getElementById("queue")!.getBoundingClientRect();
      const sidebar = document.querySelector<HTMLElement>(".sidebar")!;
      return {
        productionBottom: production.bottom,
        queueBottom: queue.bottom,
        sidebarFits: sidebar.scrollHeight <= sidebar.clientHeight,
      };
    });
    expect(geometry.queueBottom).toBeLessThanOrEqual(
      geometry.productionBottom + 1,
    );
    expect(geometry.sidebarFits).toBe(true);
    const target = await tilePoint(page, destination[0], destination[1]);
    await page.mouse.click(target.x, target.y, { button: "right" });
    await page.getByRole("button", { name: /^Pause/ }).click();
    const moved = await page.evaluate((id) => {
      const game = window.__BAC__!;
      game.advance(90);
      return game.snapshot().state.entities.find((e) => e.id === id)!;
    }, ship.id);
    expect(moved.x).toBeGreaterThan(ship.x);
    await page.screenshot({ path: info.outputPath(`${kind}-selected.png`) });
    await resumeMatch(page);
    await clickCanvasAt(
      page,
      await page.evaluate((id) => window.__BAC__!.screenPoint(id)!, port.id),
    );
    await expect(page.locator("#production-title")).toHaveText(
      "Port production",
    );
    expect(
      (await page.locator("#production-group-body-ships").boundingBox())!
        .height,
    ).toBeCloseTo(viewport.height, 0);
  }
  await page.getByRole("button", { name: /^Pause/ }).click();
  const saved = await page.evaluate(() => window.__BAC__!.snapshot().state);
  await page.getByRole("button", { name: "Save and leave" }).click();
  await page.getByRole("button", { name: /Continue saved match/ }).click();
  await expect(page.locator("#paused-banner")).toBeVisible();
  expect(await page.evaluate(() => window.__BAC__!.snapshot().state)).toEqual(
    saved,
  );
  expect(errors).toEqual([]);
});
