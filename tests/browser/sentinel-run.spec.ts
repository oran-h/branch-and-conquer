import { expect, test } from "@playwright/test";
import { exploreBattlefield } from "./fog";
import type Phaser from "phaser";
import { WORLD_TO_SCREEN } from "../../apps/web/src/rendering/metrics";
import type { Entity } from "../../packages/shared/src";
import type { BattleScene } from "../../apps/web/src/game/BattleScene";
import type * as Session from "../../apps/web/src/game/session";

test("Sentinels on both teams run only while covering ground", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  // Red's lane is mid-map on the 72x48 battlefield, outside what blue has
  // explored, so its Sentinel would not be drawn (#418).
  await exploreBattlefield(page);

  const sample = await page.evaluate(async (worldToScreen) => {
    const scenePath = "/src/game/create-renderer.ts";
    const sessionPath = "/src/game/session.ts";
    const { battle }: { battle: BattleScene } = await import(
      /* @vite-ignore */ scenePath
    );
    const { view, issue }: typeof Session = await import(
      /* @vite-ignore */ sessionPath
    );
    const { state } = view;
    // Keep the opposing scout from taking a new order when its test leg ends.
    state.explored[1].fill(1);
    const blue = state.entities.find(
      (e) => e.kind === "soldier" && e.owner === 0,
    )!;
    // Not red's oldest Sentinel: the computer sends that one scouting
    // whenever it is idle, which would take over the staged lane (#418).
    const red = state.entities
      .filter((e) => e.kind === "soldier" && e.owner === 1)
      .at(-1)!;
    const drawn = () =>
      new Promise<void>((resolve) =>
        battle.sys.game.events.once("postrender", resolve),
      );
    const advance = async (ticks: number) => {
      window.__BAC__!.advance(ticks);
      await drawn();
    };

    // Two open lanes, far from combat. Each team takes a different heading.
    for (const [unit, tx, ty, dx] of [
      [blue, 5, 5, 3],
      [red, 32, 21, -2],
    ] as const) {
      for (let x = tx - 3; x <= tx + 3; x++)
        state.map.terrain[ty * state.map.width + x] = 0;
      unit.x = tx * 1000 + 500;
      unit.y = ty * 1000 + 500;
      unit.movement!.path = [];
      unit.order = {
        type: "move",
        destination: { x: unit.x + dx * 1000, y: unit.y },
      };
    }

    // Sample the Phaser image actually drawn on the battlefield after each
    // paused simulation step, including its physical atlas row and column.
    const pose = (unit: Entity) => {
      const sprite = battle.children.list.find((object) => {
        const image = object as Phaser.GameObjects.Image;
        return (
          image.texture?.key === `soldier-3d-${unit.owner}` &&
          Math.abs(image.x - unit.x * worldToScreen) < 0.01 &&
          Math.abs(image.y - unit.y * worldToScreen) < 0.01
        );
      }) as Phaser.GameObjects.Image | undefined;
      if (!sprite)
        throw Error(
          `Rendered Sentinel ${unit.id} missing at ${unit.x}, ${unit.y}`,
        );
      return {
        x: unit.x,
        y: unit.y,
        row: sprite.frame.cutY / 96,
        column: sprite.frame.cutX / 96,
        order: unit.order.type,
      };
    };

    const runs = [];
    for (let i = 0; i < 5; i++) {
      await advance(2);
      runs.push([pose(blue), pose(red)]);
    }
    await drawn();
    await drawn();
    const paused = [pose(blue), pose(red)];

    // Submit Stop through the same command handler used by the controls.
    // Resume only for command admission, then advance exact ticks while paused.
    view.paused = false;
    const stopped = issue({ type: "stop", entityIds: [blue.id] });
    view.paused = true;
    await advance(2);
    const stoppedBlue = pose(blue);
    await advance(40);
    const afterArrival = [pose(blue), pose(red)];

    // Enclose the blue Sentinel's tile. The destination is legal, but no
    // path leads there, so the order ends (#284) without the Sentinel
    // taking a step or running in place (#418).
    const tileX = Math.floor(blue.x / 1000),
      tileY = Math.floor(blue.y / 1000);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const)
      state.map.terrain[(tileY + dy) * state.map.width + tileX + dx] = 1;
    view.paused = false;
    const ordered = issue({
      type: "move",
      entityIds: [blue.id],
      destination: { x: 8500, y: 5500 },
    });
    view.paused = true;
    await advance(8);
    return {
      runs,
      paused,
      stopped,
      stoppedBlue,
      afterArrival,
      ordered,
      blocked: pose(blue),
    };
  }, WORLD_TO_SCREEN);

  for (const [team, heading] of [
    [0, 0],
    [1, 8],
  ] as const) {
    const run = sample.runs.map((pair) => pair[team]!);
    expect(new Set(run.map((p) => p.row)).size).toBeGreaterThan(2);
    expect(
      run.every((p) => p.row >= 1 && p.row <= 8 && p.column === heading),
    ).toBe(true);
    expect(run[0]!.x).not.toBe(run[run.length - 1]!.x);
  }
  expect(sample.paused).toEqual(sample.runs.at(-1));
  expect(sample.stopped).toBe(true);
  expect(sample.stoppedBlue).toMatchObject({
    order: "idle",
    row: 0,
    column: 0,
  });
  expect(sample.afterArrival[0]).toEqual(sample.stoppedBlue);
  expect(sample.afterArrival[1]).toMatchObject({
    order: "idle",
    row: 0,
    column: 8,
  });
  expect(Math.abs(sample.afterArrival[1]!.x - 30500)).toBeLessThan(160);
  expect(sample.ordered).toBe(true);
  expect(sample.blocked).toEqual(sample.stoppedBlue);
});
