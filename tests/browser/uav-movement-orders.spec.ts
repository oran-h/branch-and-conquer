import { expect, test } from "@playwright/test";
import type * as Session from "../../apps/web/src/game/session";
import type * as Simulation from "../../packages/simulation/src/index";
import type { BattleScene } from "../../apps/web/src/game/BattleScene";
import { clickCanvasAt } from "./canvas-input";
import { resumeMatch } from "./match-controls";

test("native Shift waypoints reach the final UAV loiter point and Patrol repeats both legs", async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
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
    state.players[1].credits = 1;
    const uav = spawnEntity(state, "uav", 0, { x: 28_500, y: 10_500 });
    view.selected = [];
    view.practice = true;
    window.__BAC__!.advance(1);
    return { id: uav.id, width: state.map.width, height: state.map.height };
  }, `/@fs${process.cwd()}/packages/simulation/src/index.ts`);
  const minimap = (await page.locator("#minimap").boundingBox())!;
  await page.mouse.click(
    minimap.x + (minimap.width * 33.5) / fixture.width,
    minimap.y + (minimap.height * 13.5) / fixture.height,
  );
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  async function capture(name: string): Promise<void> {
    await expect(page.locator("#paused-banner")).toBeVisible();
    const unit = await page.evaluate(
      (id) =>
        window
          .__BAC__!.snapshot()
          .state.entities.find((unit) => unit.id === id)!,
      fixture.id,
    );
    // Pan through the minimap so the paused menu does not cover the UAV.
    await page.mouse.click(
      minimap.x + (minimap.width * unit.x) / (fixture.width * 1000),
      minimap.y + (minimap.height * (unit.y + 5000)) / (fixture.height * 1000),
    );
    await page.waitForFunction(() => window.__BAC__!.viewDrawn());
    await page.screenshot({ path: info.outputPath(name) });
    // Restore the camera before using the native click points below.
    await page.mouse.click(
      minimap.x + (minimap.width * 33.5) / fixture.width,
      minimap.y + (minimap.height * 13.5) / fixture.height,
    );
    await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  }
  const points = await page.evaluate(async (id) => {
    const path = "/src/game/create-renderer.ts";
    const { battle }: { battle: BattleScene } = await import(
      /* @vite-ignore */ path
    );
    const start = window.__BAC__!.screenPoint(id)!;
    const zoom = battle.cameras.main.zoom;
    return {
      start,
      body: { x: start.x, y: start.y - 64 * zoom },
      first: { x: start.x + 5 * 40 * zoom, y: start.y },
      last: { x: start.x + 10 * 40 * zoom, y: start.y + 6 * 40 * zoom },
    };
  }, fixture.id);
  await clickCanvasAt(page, points.body);
  await expect(page.locator("#selection-title")).toHaveText("UAV");
  await clickCanvasAt(page, points.first, { button: "right" });
  await page.keyboard.down("Shift");
  try {
    await clickCanvasAt(page, points.last, { button: "right" });
  } finally {
    await page.keyboard.up("Shift");
  }
  await page.getByRole("button", { name: /^Pause/ }).click();
  const queued = await page.evaluate((id) => {
    const game = window.__BAC__!;
    game.advance(1);
    const unit = game
      .snapshot()
      .state.entities.find((entity) => entity.id === id)!;
    return { order: unit.order, waypoints: unit.waypoints };
  }, fixture.id);
  expect(queued.order.type).toBe("move");
  expect(queued.waypoints).toHaveLength(1);
  expect(queued.waypoints![0]!.type).toBe("move");
  if (queued.order.type !== "move")
    throw new Error("Expected a native move order");
  const first = queued.order.destination;
  const last = queued.waypoints![0]!.destination;
  // Native clicks are rounded to screen pixels before world conversion.
  // Bound that projection error to 0.05 tile, then verify the exact accepted
  // route rather than assuming a pixel lands on an exact world coordinate.
  expect(Math.hypot(first.x - 33_500, first.y - 10_500)).toBeLessThan(50);
  expect(Math.hypot(last.x - 38_500, last.y - 16_500)).toBeLessThan(50);
  await capture("uav-queued-route.png");
  const completed = await page.evaluate(
    ({ id, first }) => {
      const game = window.__BAC__!;
      let visitedFirst = false;
      for (let tick = 0; tick < 300; tick++) {
        game.advance(1);
        const unit = game
          .snapshot()
          .state.entities.find((entity) => entity.id === id)!;
        visitedFirst ||= Math.hypot(unit.x - first.x, unit.y - first.y) < 160;
        if (unit.order.type === "idle") return { unit, visitedFirst };
      }
      throw new Error("The queued UAV route did not finish within 300 ticks");
    },
    { id: fixture.id, first },
  );
  expect(completed.visitedFirst).toBe(true);
  expect(
    Math.hypot(completed.unit.x - last.x, completed.unit.y - last.y),
  ).toBeLessThan(160);
  expect(completed.unit.waypoints).toEqual([]);
  expect(completed.unit.uav).toMatchObject({
    loiter: last,
    munitions: 15,
  });
  await capture("uav-route-completed.png");

  await resumeMatch(page);
  await page.getByRole("button", { name: "Patrol", exact: true }).click();
  await clickCanvasAt(page, points.start);
  await page.getByRole("button", { name: /^Pause/ }).click();
  const turning = await page.evaluate((id) => {
    const game = window.__BAC__!;
    for (let tick = 0; tick < 300; tick++) {
      game.advance(1);
      const unit = game
        .snapshot()
        .state.entities.find((entity) => entity.id === id)!;
      if (unit.order.type !== "patrol")
        throw new Error("UAV dropped its Patrol order");
      if (unit.order.returning) return unit;
    }
    throw new Error("UAV never started the patrol return leg");
  }, fixture.id);
  expect(Math.hypot(turning.x - 28_500, turning.y - 10_500)).toBeLessThan(750);
  await expect(page.locator("#selection-description")).toContainText(
    "Munitions 15/15",
  );
  await capture("uav-patrol-returning.png");
  const repeated = await page.evaluate((id) => {
    const game = window.__BAC__!;
    for (let tick = 0; tick < 300; tick++) {
      game.advance(1);
      const unit = game
        .snapshot()
        .state.entities.find((entity) => entity.id === id)!;
      if (unit.order.type !== "patrol")
        throw new Error("UAV stopped during its return leg");
      if (!unit.order.returning)
        return {
          unit,
          distanceToOrigin: Math.hypot(
            unit.x - unit.order.origin.x,
            unit.y - unit.order.origin.y,
          ),
        };
    }
    throw new Error("UAV never completed its patrol return leg");
  }, fixture.id);
  expect(repeated.distanceToOrigin).toBeLessThan(1500);
  expect(repeated.unit.uav!.munitions).toBe(15);
  await capture("uav-patrol-repeated.png");
  expect(errors).toEqual([]);
});
