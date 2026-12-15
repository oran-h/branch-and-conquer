import { expect, test, type Page } from "@playwright/test";
import type Phaser from "phaser";
import type * as Session from "../../apps/web/src/game/session";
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
      invalid: overlay.commandBuffer.includes(0xee6a5c),
      valid: overlay.commandBuffer.includes(0x8de07a),
    };
  });
}

test("Dig trench refuses a strongpoint without payment and still creates usable cover beside it", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/?seed=42");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());
  // Only the encounter is staged. Selection, digging and movement below
  // use real canvas clicks and the existing Dig trench button.
  const fixture = await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { view }: typeof Session = await import(/* @vite-ignore */ path);
    const state = view.state;
    const sentinel = state.entities.find(
      (unit) => unit.kind === "soldier" && unit.owner === 0,
    )!;
    const building = state.garrisons![0]!;
    state.entities = state.entities.filter(
      (unit) => unit.kind === "headquarters" || unit.id === sentinel.id,
    );
    for (const unit of state.entities) unit.queue = [];
    state.commands = [];
    state.players[0].credits = 1000;
    state.players[1].credits = 1;
    sentinel.x = building.x + 2000;
    sentinel.y = building.y;
    sentinel.order = { type: "idle" };
    sentinel.movement!.path = [];
    sentinel.movement!.pathGoal = "";
    view.selected = [];
    view.practice = true;
    window.__BAC__!.advance(1);
    return {
      id: sentinel.id,
      x: building.x,
      y: building.y,
      width: state.map.width,
      height: state.map.height,
      tileX: Math.floor(building.x / 1000) + 2,
      tileY: Math.floor(building.y / 1000) - 1,
      health: building.health,
    };
  });
  const minimap = (await page.locator("#minimap").boundingBox())!;
  await page.mouse.click(
    minimap.x + (minimap.width * (fixture.x + 1000)) / 1000 / fixture.width,
    minimap.y + (minimap.height * fixture.y) / 1000 / fixture.height,
  );
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  const points = await page.evaluate(async (id) => {
    const path = "/src/game/create-renderer.ts";
    const { battle }: { battle: BattleScene } = await import(
      /* @vite-ignore */ path
    );
    const sentinel = window.__BAC__!.screenPoint(id)!;
    const tile = 40 * battle.cameras.main.zoom;
    return {
      sentinel,
      blocked: { x: sentinel.x - 2 * tile, y: sentinel.y },
      open: { x: sentinel.x, y: sentinel.y - tile },
    };
  }, fixture.id);
  await clickCanvasAt(page, points.sentinel);
  const dig = page.locator("#dig-trench");
  await expect(dig).toBeEnabled();
  await dig.click();
  await page.mouse.move(points.blocked.x, points.blocked.y);
  await expect
    .poll(() => previewColors(page))
    .toEqual({ invalid: true, valid: false });
  await clickCanvasAt(page, points.blocked);
  await expect(page.locator("#message")).toHaveText(
    "A building is in the way.",
  );
  await page.evaluate(() => window.__BAC__!.advance(1));
  const rejected = await page.evaluate(() => {
    const { state } = window.__BAC__!.snapshot();
    return {
      credits: state.players[0].credits,
      trenches: state.trenches,
      health: state.garrisons![0]!.health,
    };
  });
  expect(rejected).toEqual({
    credits: 1000,
    trenches: [],
    health: fixture.health,
  });
  await expect(dig).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({
    path: info.outputPath("strongpoint-trench-refused.png"),
  });

  // Reuse the still-armed action on genuinely open ground just outside the shell.
  await page.mouse.move(points.open.x, points.open.y);
  await expect
    .poll(() => previewColors(page))
    .toEqual({ invalid: false, valid: true });
  await page.screenshot({ path: info.outputPath("adjacent-trench-valid.png") });
  await clickCanvasAt(page, points.open);
  await expect(dig).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#credits")).toHaveText("940");
  await expect
    .poll(() => page.evaluate(() => window.__BAC__!.snapshot().state.trenches))
    .toEqual([{ owner: 0, tileX: fixture.tileX, tileY: fixture.tileY }]);
  await clickCanvasAt(page, points.open, { button: "right" });
  await page.evaluate(() => window.__BAC__!.advance(80));
  await expect(page.locator("#selection-description")).toContainText(
    "Entrenched (−35% damage)",
  );
  await page.screenshot({
    path: info.outputPath("adjacent-trench-occupied.png"),
  });
  expect(errors).toEqual([]);
});
