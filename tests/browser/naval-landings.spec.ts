import { expect, test, type Page } from "@playwright/test";
import { clickCanvasAt } from "./canvas-input";
import { resumeMatch } from "./match-controls";
import type { Entity } from "../../packages/shared/src";

async function tilePoint(page: Page, x: number, y: number) {
  return page.evaluate(
    ([x, y]) => {
      const game = window.__BAC__!;
      const state = game.snapshot().state;
      const hq = state.entities.find((e) => e.id === 1)!;
      const anchor = state.entities.find(
        (e) =>
          e.owner === 0 && e.kind === "soldier" && e.x !== hq.x && e.y !== hq.y,
      )!;
      const a = game.screenPoint(hq.id)!,
        b = game.screenPoint(anchor.id)!;
      return {
        x: a.x + (((x! + 0.5) * 1000 - hq.x) * (b.x - a.x)) / (anchor.x - hq.x),
        y: a.y + (((y! + 0.5) * 1000 - hq.y) * (b.y - a.y)) / (anchor.y - hq.y),
      };
    },
    [x, y],
  );
}
async function select(page: Page, id: number) {
  await clickCanvasAt(
    page,
    await page.evaluate((id) => window.__BAC__!.screenPoint(id)!, id),
  );
}
async function pauseAndAdvance(page: Page, ticks: number) {
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.evaluate((ticks) => window.__BAC__!.advance(ticks), ticks);
}

test("boards a Gunboat, lands on an island, earns Port credits, saves and attacks the enemy coast through native controls", async ({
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
    view.state.players[0].credits = 5000;
    // Isolate the native landing/economy flow from a competing island raid.
    // Separate normal/hard scenarios exercise the actual opponent strategy.
    view.state.players[1].credits = 0;
    view.state.entities = view.state.entities.filter(
      (e: Entity) => e.owner === 0 || e.kind === "headquarters",
    );
    for (const e of view.state.entities as Entity[])
      if (e.owner === 1) e.queue = [];
    view.state.commands = view.state.commands.filter(
      (command: { playerId: number }) => command.playerId === 0,
    );
  });
  expect(
    await page.evaluate(
      () => window.__BAC__!.snapshot().state.players[0].credits,
    ),
  ).toBe(5000);
  expect(
    await page.evaluate(
      () =>
        window
          .__BAC__!.snapshot()
          .state.entities.filter(
            (e) => e.owner === 1 && e.kind !== "headquarters",
          ).length,
    ),
  ).toBe(0);
  const actor = await page.evaluate(
    () =>
      window
        .__BAC__!.snapshot()
        .state.entities.filter((e) => e.owner === 0 && e.kind === "soldier")
        .at(-1)!.id,
  );
  await page.locator("#production-group-toggle-buildings").click();
  await page.locator("#build-port").click();
  await clickCanvasAt(page, await tilePoint(page, 18, 20));
  await expect(page.locator("#message")).toHaveText("Port under construction.");
  await pauseAndAdvance(page, 310);
  const homePort = await page.evaluate(
    () =>
      window
        .__BAC__!.snapshot()
        .state.entities.find((e) => e.owner === 0 && e.kind === "port")!.id,
  );
  await resumeMatch(page);
  await select(page, homePort);
  await expect(page.locator("#production-title")).toHaveText("Port production");
  await page.locator("#produce-gunboat").click();
  await pauseAndAdvance(page, 310);
  const boat = await page.evaluate(
    () =>
      window
        .__BAC__!.snapshot()
        .state.entities.find((e) => e.owner === 0 && e.kind === "gunboat")!.id,
  );
  await resumeMatch(page);
  await select(page, actor);
  await clickCanvasAt(
    page,
    await page.evaluate((id) => window.__BAC__!.screenPoint(id)!, boat),
    { button: "right" },
  );
  await pauseAndAdvance(page, 180);
  expect(
    await page.evaluate(
      (id) =>
        window.__BAC__!.snapshot().state.entities.find((e) => e.id === id)
          ?.passengers?.length,
      boat,
    ),
  ).toBe(1);
  const saved = await page.evaluate(() => window.__BAC__!.snapshot().state);
  await page.getByRole("button", { name: "Save and leave" }).click();
  await page.getByRole("button", { name: /Continue saved match/ }).click();
  await expect(page.locator("#paused-banner")).toBeVisible();
  expect(await page.evaluate(() => window.__BAC__!.snapshot().state)).toEqual(
    saved,
  );
  await resumeMatch(page);
  await select(page, boat);
  await expect(page.locator("#selection-description")).toContainText(
    "Sentinels aboard 1/4",
  );
  await page.screenshot({ path: info.outputPath("naval-boarding.png") });
  await page.locator("#fit-map").click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await clickCanvasAt(page, await tilePoint(page, 31, 24), { button: "right" });
  await pauseAndAdvance(page, 300);
  await resumeMatch(page);
  await select(page, boat);
  await expect(page.locator("#unload")).toBeEnabled();
  await page.locator("#unload").click();
  await pauseAndAdvance(page, 1);
  expect(
    await page.evaluate(
      (id) =>
        window.__BAC__!.snapshot().state.entities.some((e) => e.id === id),
      actor,
    ),
  ).toBe(true);
  await resumeMatch(page);
  await select(page, actor);
  await clickCanvasAt(page, await tilePoint(page, 34, 24), { button: "right" });
  await pauseAndAdvance(page, 120);
  await resumeMatch(page);
  await page.locator("#production-group-toggle-buildings").click();
  await page.locator("#build-port").click();
  await clickCanvasAt(page, await tilePoint(page, 32, 24));
  await expect(page.locator("#message")).toHaveText("Port under construction.");
  await pauseAndAdvance(page, 310);
  const islandPort = await page.evaluate(
    () =>
      window
        .__BAC__!.snapshot()
        .state.entities.find(
          (e) => e.owner === 0 && e.kind === "port" && e.x > 30000,
        )!.id,
  );
  await resumeMatch(page);
  await select(page, islandPort);
  await expect(page.locator("#production-title")).toHaveText("Port production");
  await page.locator("#production-group-toggle-support").click();
  await expect(page.locator("#produce-harvester")).toBeEnabled();
  await page.locator("#produce-harvester").click();
  await pauseAndAdvance(page, 900);
  const income = await page.evaluate(() => window.__BAC__!.snapshot().state);
  expect(
    income.entities.some(
      (e) =>
        e.owner === 0 && e.kind === "harvester" && e.x > 30000 && e.x < 41000,
    ),
  ).toBe(true);
  expect(income.map.deposits.find((d) => d.id === 5)!.amount).toBeLessThan(
    4000,
  );
  expect(income.players[0].gathered).toBeGreaterThan(saved.players[0].gathered);
  await resumeMatch(page);
  await select(page, islandPort);
  await page.locator("#production-group-toggle-support").click();
  await page.screenshot({ path: info.outputPath("naval-island-economy.png") });
  await select(page, actor);
  await clickCanvasAt(
    page,
    await page.evaluate((id) => window.__BAC__!.screenPoint(id)!, boat),
    { button: "right" },
  );
  await pauseAndAdvance(page, 180);
  expect(
    await page.evaluate(
      (id) =>
        window.__BAC__!.snapshot().state.entities.find((e) => e.id === id)
          ?.passengers?.length,
      boat,
    ),
  ).toBe(1);
  await resumeMatch(page);
  await select(page, boat);
  await clickCanvasAt(page, await tilePoint(page, 52, 23), { button: "right" });
  await pauseAndAdvance(page, 400);
  await resumeMatch(page);
  await select(page, boat);
  await page.locator("#unload").click();
  await pauseAndAdvance(page, 1);
  const landed = await page.evaluate(
    (id) => window.__BAC__!.snapshot().state.entities.find((e) => e.id === id)!,
    actor,
  );
  expect(landed.x).toBeGreaterThan(53000);
  await resumeMatch(page);
  await select(page, actor);
  const enemyHq = await page.evaluate(
    () =>
      window
        .__BAC__!.snapshot()
        .state.entities.find((e) => e.owner === 1 && e.kind === "headquarters")!
        .id,
  );
  await clickCanvasAt(
    page,
    await page.evaluate((id) => window.__BAC__!.screenPoint(id)!, enemyHq),
    { button: "right" },
  );
  await pauseAndAdvance(page, 150);
  const assault = await page.evaluate(() => window.__BAC__!.snapshot().state);
  const target = assault.entities.find((e) => e.id === enemyHq)!;
  expect(target.health).toBeLessThan(target.maxHealth);
  expect(
    assault.events.some((e) => e.type === "shot" && e.entityId === actor),
  ).toBe(true);
  await page.screenshot({ path: info.outputPath("naval-enemy-landing.png") });
  expect(errors).toEqual([]);
});
