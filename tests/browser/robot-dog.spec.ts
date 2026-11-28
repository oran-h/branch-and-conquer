import { expect, test } from "@playwright/test";
import type Phaser from "phaser";
import type { BattleScene } from "../../apps/web/src/game/BattleScene";
import {
  DEFINITIONS,
  ROBOT_DOG_DISARM_TICKS,
  tileCenter,
} from "../../packages/content/src";
import { TILE } from "../../packages/shared/src";

import { clickCanvasAt } from "./canvas-input";

// Just outside the blue headquarters’ build area in Verdant Divide.
const mineTile = { tileX: 17, tileY: 34 };
const mineCenter = tileCenter(mineTile.tileX, mineTile.tileY);
const dogDefinition = DEFINITIONS["robot-dog"];

test("trains a Robot Dog and resumes disarming a detected mine after Continue", async ({
  page,
}, info) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__?.viewDrawn());

  // The skirmish opponent does not place mines by itself. Give it a mine on
  // open ground through the standard placement command, then put its Sentinel
  // back so the disarm has no combat interference.
  const pause = page.getByRole("button", { name: /^Pause/ });
  const resume = async () => {
    await page.getByRole("button", { name: /Resume match$/ }).click();
    await expect(page.locator("#paused-banner")).toBeHidden();
    await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  };
  await pause.click();
  const mine = await page.evaluate(
    async ({ at, mineTile }) => {
      // Reuse Vite's loaded module URLs to share the actual live session,
      // including any hot-reload query parameters.
      const resources = performance.getEntriesByType("resource").reverse();
      const loadedModule = (suffix: string) => {
        const entry = resources.find((resource) =>
          new URL(resource.name).pathname.endsWith(suffix),
        );
        if (!entry) throw new Error(`Module not loaded: ${suffix}`);
        return entry.name;
      };
      const session = loadedModule("/src/game/session.ts");
      const simulation = loadedModule("/packages/simulation/src/index.ts");
      const { view } = (await import(
        /* @vite-ignore */ session
      )) as typeof import("../../apps/web/src/game/session");
      const { submitCommand } = (await import(
        /* @vite-ignore */ simulation
      )) as typeof import("../../packages/simulation/src");
      const state = view.state;
      const guard = state.entities.find(
        (entity) => entity.owner === 1 && entity.kind === "soldier",
      )!;
      const before = { x: guard.x, y: guard.y };
      Object.assign(guard, at);
      const result = submitCommand(state, {
        type: "place-mine",
        playerId: 1,
        tick: state.tick,
        sentinelId: guard.id,
      });
      if (!result.ok) throw new Error(result.reason);
      const advanced = window.__BAC__!.advance(1);
      Object.assign(guard, before);
      const mine = state.mines.find(
        (mine) =>
          mine.tileX === mineTile.tileX && mine.tileY === mineTile.tileY,
      );
      if (!mine) {
        throw new Error(
          `Enemy mine not placed after ${advanced.advanced} tick(s), pending commands: ${state.commands.length}`,
        );
      }
      return mine;
    },
    { at: mineCenter, mineTile },
  );
  expect(mine).toMatchObject({ id: expect.any(Number), owner: 1, ...mineTile });
  await resume();

  // Train through the actual production panel. Track spending independently
  // of any Harvester income arriving during the scenario.
  const spent = () =>
    page.evaluate(() => {
      const player = window.__BAC__!.snapshot().state.players[0];
      return player.gathered - player.credits;
    });
  const before = await spent();
  await page.getByRole("button", { name: "Support & Economy" }).click();
  const train = page.getByRole("button", { name: /Robot Dog/ });
  await expect(train).toContainText("2.5 sec");
  await train.click();
  await expect.poll(spent).toBe(before + dogDefinition.cost);
  await pause.click();
  await page.evaluate(
    (ticks) => window.__BAC__!.advance(ticks),
    dogDefinition.buildTicks,
  );
  const dog = await page.evaluate(() =>
    window
      .__BAC__!.snapshot()
      .state.entities.find(
        (entity) => entity.owner === 0 && entity.kind === "robot-dog",
      ),
  );
  expect(dog).toBeDefined();
  const dogId = dog!.id;

  // Start the native input journey away from the crowded production exit.
  await page.evaluate(async (dogId) => {
    const session = performance
      .getEntriesByType("resource")
      .reverse()
      .find((entry) =>
        new URL(entry.name).pathname.endsWith("/src/game/session.ts"),
      )!.name;
    const { view }: typeof import("../../apps/web/src/game/session") =
      await import(/* @vite-ignore */ session);
    const dog = view.state.entities.find((entity) => entity.id === dogId)!;
    dog.x = 10500;
    dog.y = 32500;
    window.__BAC__!.advance(1);
  }, dogId);
  await resume();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  const dogPoint = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    dogId,
  );
  await clickCanvasAt(page, dogPoint);
  await expect(page.locator("#selection-title")).toHaveText("Robot Dog");
  await expect(page.locator("#attack-move")).toBeDisabled();

  const minePoint = await page.evaluate((position) => {
    const bac = window.__BAC__!;
    const entities = bac.snapshot().state.entities;
    const blue = entities.find(
      (entity) => entity.owner === 0 && entity.kind === "headquarters",
    )!;
    const red = entities.find(
      (entity) => entity.owner === 1 && entity.kind === "headquarters",
    )!;
    const from = bac.screenPoint(blue.id)!;
    const to = bac.screenPoint(red.id)!;
    const scale = (to.x - from.x) / (red.x - blue.x);
    return {
      x: from.x + (position.x - blue.x) * scale,
      y: from.y + (position.y - blue.y) * scale,
      tileSize: 1000 * scale,
    };
  }, mineCenter);
  const mineObserved = (ticks = 0) =>
    page.evaluate(
      async ({ mineId, ticks }) => {
        const path = performance
          .getEntriesByType("resource")
          .reverse()
          .find((entry) =>
            new URL(entry.name).pathname.endsWith("/src/game/session.ts"),
          )!.name;
        const { observed }: typeof import("../../apps/web/src/game/session") =
          await import(/* @vite-ignore */ path);
        if (ticks) window.__BAC__!.advance(ticks);
        return observed().mines.some((mine) => mine.id === mineId);
      },
      { mineId: mine.id, ticks },
    );
  expect(await mineObserved()).toBe(false);
  await clickCanvasAt(
    page,
    { x: minePoint.x - minePoint.tileSize, y: minePoint.y },
    {
      button: "right",
    },
  );
  await expect.poll(() => mineObserved(3)).toBe(true);

  // Shift keeps the current route and queues a move even on a detected mine.
  await page.keyboard.down("Shift");
  await clickCanvasAt(page, minePoint, { button: "right" });
  await page.keyboard.up("Shift");
  await expect
    .poll(() =>
      page.evaluate((id) => {
        const dog = window
          .__BAC__!.snapshot()
          .state.entities.find((e) => e.id === id)!;
        return { order: dog.order.type, queued: dog.waypoints?.length };
      }, dogId),
    )
    .toEqual({ order: "move", queued: 1 });

  // A plain right-click replaces those movement orders with disarm.
  await clickCanvasAt(page, minePoint, { button: "right" });
  await expect(page.locator("#message")).toHaveText("Order acknowledged.");
  await pause.click();

  // Step deterministically to the beginning of disarm and halfway through.
  const working = await page.evaluate(
    ({ dogId, workTicks }) => {
      const bac = window.__BAC__!;
      for (let tick = 0; tick < 160; tick++) {
        const state = bac.snapshot().state;
        const dog = state.entities.find((entity) => entity.id === dogId);
        if (
          dog?.order.type === "disarm-mine" &&
          dog.order.completesAt !== null
        ) {
          const ticksToMidpoint =
            dog.order.completesAt - state.tick - workTicks / 2;
          if (ticksToMidpoint > 0) bac.advance(ticksToMidpoint);
          return bac
            .snapshot()
            .state.entities.find((entity) => entity.id === dogId);
        }
        bac.advance(1);
      }
    },
    { dogId, workTicks: ROBOT_DOG_DISARM_TICKS },
  );
  expect(working?.order).toMatchObject({
    type: "disarm-mine",
    mineId: mine.id,
  });
  expect(
    Math.abs(Math.floor(working!.x / TILE) - mineTile.tileX) +
      Math.abs(Math.floor(working!.y / TILE) - mineTile.tileY),
  ).toBe(1);
  await expect(page.locator("#selection-description")).toContainText(
    "Disarming mine · 3 s remaining",
  );
  const disarmPose = await page.evaluate(async () => {
    const source = performance
      .getEntriesByType("resource")
      .reverse()
      .find((entry) =>
        new URL(entry.name).pathname.endsWith("/src/game/create-renderer.ts"),
      )!.name;
    const { battle }: { battle: BattleScene } = await import(
      /* @vite-ignore */ source
    );
    await new Promise<void>((done) =>
      battle.sys.game.events.once("postrender", done),
    );
    const dog = battle.children.list.find(
      (object) =>
        (object as Phaser.GameObjects.Image).texture?.key === "robot-dog-0",
    ) as Phaser.GameObjects.Image;
    return Number(dog.frame.name);
  });
  expect(disarmPose).toBe(0);
  const saved = await page.evaluate(() => window.__BAC__!.snapshot().state);
  expect(saved.mines).toContainEqual(mine);
  await page.getByRole("button", { name: "Save and leave" }).click();
  const continueMatch = page.getByRole("button", {
    name: /Continue saved match/,
  });
  await expect(continueMatch).toBeInViewport();
  await continueMatch.click();
  await expect(page.locator("#paused-banner")).toBeVisible();
  const restored = await page.evaluate(() => window.__BAC__!.snapshot().state);
  expect(restored).toEqual(saved);

  // Capture the restored action with the native pause banner out of the way.
  await resume();
  const restoredDogPoint = await page.evaluate(
    (id) => window.__BAC__!.screenPoint(id)!,
    dogId,
  );
  await clickCanvasAt(page, restoredDogPoint);
  await expect(page.locator("#selection-description")).toContainText(
    /Disarming mine/,
  );
  await page.screenshot({ path: info.outputPath("robot-dog-disarming.png") });
  await pause.click();

  await page.evaluate(
    (ticks) => window.__BAC__!.advance(ticks),
    ROBOT_DOG_DISARM_TICKS / 2 + 2,
  );
  await expect(page.locator("#selection-description")).not.toContainText(
    /disarming/i,
  );
  const after = await page.evaluate(() => window.__BAC__!.snapshot().state);
  expect(after.mines.some((target) => target.id === mine.id)).toBe(false);
  expect(after.entities.find((entity) => entity.id === dogId)).toMatchObject({
    health: dogDefinition.health,
    order: { type: "idle" },
    x: working!.x,
    y: working!.y,
  });
  await page.getByRole("button", { name: "Main menu", exact: true }).click();
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  const fresh = await page.evaluate(() => window.__BAC__!.snapshot().state);
  expect(fresh.entities.some((unit) => unit.kind === "robot-dog")).toBe(false);
  expect(fresh.mines).toHaveLength(0);
  await expect(page.locator("#selection-description")).not.toContainText(
    /disarming/i,
  );
  expect(errors).toEqual([]);
});
