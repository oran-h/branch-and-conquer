import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import type { view as GameView } from "../../apps/web/src/game/session";
import type { spawnEntity as SpawnEntity } from "../../packages/simulation/src/entities";
import { clickCanvasAt } from "./canvas-input";

test("empty selection gives the Infantry roster room for two whole rows at 1366×768", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await expect(page.locator(".selection-panel")).toHaveClass(/is-empty/);
  await expect(page.locator("#queue-count")).toHaveText("0 / 5");

  const geometry = await page
    .locator("#production-group-body-infantry")
    .evaluate((grid) => {
      const tile = grid.querySelector<HTMLElement>(".production-button")!;
      const style = getComputedStyle(grid);
      const needed =
        tile.getBoundingClientRect().height * 2 +
        parseFloat(style.rowGap) +
        parseFloat(style.paddingTop) +
        parseFloat(style.paddingBottom) +
        parseFloat(style.borderTopWidth) +
        parseFloat(style.borderBottomWidth);
      return { available: grid.getBoundingClientRect().height, needed };
    });
  expect(geometry.available).toBeGreaterThanOrEqual(geometry.needed - 1);
  await page.screenshot({
    path: test.info().outputPath("empty-infantry-1366.png"),
  });
});

test("Tank summary stays readable with four queued units and Buildings at 1440×900", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());

  await page.evaluate(async () => {
    const session = "/src/game/session.ts";
    const { view }: { view: typeof GameView } = await import(
      /* @vite-ignore */ session
    );
    view.state.players[0]!.credits = 2000;
  });
  const hq = await page.evaluate(() => window.__BAC__!.screenPoint(1)!);
  await clickCanvasAt(page, hq);
  for (let i = 0; i < 5; i++) await page.locator("#produce-soldier").click();
  await expect(page.locator("#queue-count")).toHaveText("5 / 5");
  await page.locator("#queue .queue-cancel").first().click();
  await expect(page.locator("#queue-count")).toHaveText("4 / 5");

  const simulation =
    "/@fs/" +
    resolve("packages/simulation/src/entities.ts").replaceAll("\\", "/");
  const tankId = await page.evaluate(async (path) => {
    const session = "/src/game/session.ts";
    const { view }: { view: typeof GameView } = await import(
      /* @vite-ignore */ session
    );
    const { spawnEntity }: { spawnEntity: typeof SpawnEntity } = await import(
      /* @vite-ignore */ path
    );
    const hq = view.state.entities.find((entity) => entity.id === 1)!;
    return spawnEntity(view.state, "tank", 0, {
      x: hq.x + 5000,
      y: hq.y + 3000,
    }).id;
  }, simulation);
  await clickCanvasAt(
    page,
    await page.evaluate((id) => window.__BAC__!.screenPoint(id)!, tankId),
  );
  await expect(page.locator("#selection-title")).toHaveText("Tank");
  await page.locator("#production-group-toggle-buildings").click();

  const geometry = await page.evaluate(() => {
    const panel = document
      .querySelector(".selection-panel")!
      .getBoundingClientRect();
    const title = document
      .querySelector(".selection-title")!
      .getBoundingClientRect();
    const health = document
      .querySelector(".selection-health")!
      .getBoundingClientRect();
    const attackMove = document
      .getElementById("attack-move")!
      .getBoundingClientRect();
    const patrol = document.getElementById("patrol")!.getBoundingClientRect();
    const sidebar = document.querySelector(".sidebar")!;
    return {
      titleBottom: title.bottom,
      healthBottom: health.bottom,
      panelBottom: panel.bottom,
      attackMoveBottom: attackMove.bottom,
      patrolBottom: patrol.bottom,
      outerOverflow: sidebar.scrollHeight - sidebar.clientHeight,
    };
  });
  expect(geometry.titleBottom).toBeLessThanOrEqual(geometry.panelBottom + 1);
  expect(geometry.healthBottom).toBeLessThanOrEqual(geometry.panelBottom + 1);
  expect(geometry.attackMoveBottom).toBeLessThanOrEqual(
    geometry.panelBottom + 1,
  );
  expect(geometry.patrolBottom).toBeLessThanOrEqual(geometry.panelBottom + 1);
  expect(geometry.outerOverflow).toBeLessThanOrEqual(1);
  await page.screenshot({
    path: test.info().outputPath("tank-queue-buildings-1440.png"),
  });
});
