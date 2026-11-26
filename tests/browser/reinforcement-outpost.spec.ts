import { expect, test, type Page } from "@playwright/test";
import { openGame } from "./keyboard-match";

async function stage(page: Page, action: "fund" | "block" | "clear") {
  await page.evaluate(async (action) => {
    const path = "/src/game/session.ts";
    const { view } = await import(/* @vite-ignore */ path);
    if (action === "fund") {
      view.state.players[0].credits = 1000;
      return;
    }
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++)
        if (dx || dy)
          view.state.map.terrain[(37 + dy) * view.state.map.width + 13 + dx] =
            action === "block" ? 1 : 0;
  }, action);
}

test("build an Outpost and inspect blocked and delivered reinforcements", async ({
  page,
}, info) => {
  const errors = await openGame(page);
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await stage(page, "fund");
  const home = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  const site = await page.evaluate(() => {
    const game = window.__BAC__!;
    const { entities } = game.snapshot().state;
    const a = entities.find((e) => e.id === 1)!;
    const b = entities.find((e) => e.id === 3)!;
    const pa = game.screenPoint(a.id)!;
    const pb = game.screenPoint(b.id)!;
    const scale = (pb.x - pa.x) / (b.x - a.x);
    return { x: pa.x + (13500 - a.x) * scale, y: pa.y + (37500 - a.y) * scale };
  });
  await page.mouse.click(home.x, home.y);
  await page.locator("#production-group-toggle-buildings").click();
  await page
    .getByRole("button", { name: /Build Reinforcement Outpost/ })
    .click();
  await page.mouse.click(site.x, site.y);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window
            .__BAC__!.snapshot()
            .state.entities.find((e) => e.kind === "reinforcement-outpost")?.id,
      ),
    )
    .toBeGreaterThan(0);
  const position = await page.evaluate(() => {
    const game = window.__BAC__!;
    const outpost = game
      .snapshot()
      .state.entities.find((e) => e.kind === "reinforcement-outpost")!;
    return game.screenPoint(outpost.id)!;
  });
  await page.mouse.click(position.x, position.y);
  await expect(page.locator("#selection-title")).toHaveText(
    "Reinforcement Outpost",
  );
  await expect(page.getByText(/Under construction ·/)).toBeVisible();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await stage(page, "block");
  await page.evaluate(() => window.__BAC__!.advance(1100));
  await expect(page.getByText("Sentinel ready · exit blocked")).toBeVisible();
  await page.screenshot({ path: info.outputPath("outpost-blocked.png") });
  await stage(page, "clear");
  await page.evaluate(() => window.__BAC__!.advance(1));
  await expect(page.getByText("Next Sentinel in 25s")).toBeVisible();
  const progress = page.getByRole("progressbar", {
    name: "Sentinel production progress",
  });
  await expect(progress).toBeVisible();
  await expect(progress).toHaveJSProperty("value", 0);
  await page.evaluate(() => window.__BAC__!.advance(200));
  await expect(page.getByText("Next Sentinel in 15s")).toBeVisible();
  await expect(progress).toHaveJSProperty("value", 200);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window
            .__BAC__!.snapshot()
            .state.entities.filter((e) => e.kind === "soldier" && e.owner === 0)
            .length,
      ),
    )
    .toBe(4);
  await page.screenshot({ path: info.outputPath("outpost-produced.png") });
  expect(errors).toEqual([]);
});
