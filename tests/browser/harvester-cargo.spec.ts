import { expect, test, type Page } from "@playwright/test";
import type Phaser from "phaser";
import type { BattleScene } from "../../apps/web/src/game/BattleScene";
import type * as Session from "../../apps/web/src/game/session";
import { WORLD_TO_SCREEN } from "../../apps/web/src/rendering/metrics";

const cargo = (page: Page, ticks = 0) =>
  page.evaluate(
    async ({ ticks, scale }) => {
      const renderer = "/src/game/create-renderer.ts",
        session = "/src/game/session.ts";
      const { battle }: { battle: BattleScene } = await import(
        /* @vite-ignore */ renderer
      );
      const { view }: typeof Session = await import(/* @vite-ignore */ session);
      if (ticks) window.__BAC__!.advance(ticks);
      await new Promise<void>((resolve) =>
        battle.sys.game.events.once("postrender", resolve),
      );
      const objects = battle.children.list as Phaser.GameObjects.Image[];
      const overlays = battle.children.list.find(
        (e) => (e as Phaser.GameObjects.Graphics).depth === 10000,
      ) as Phaser.GameObjects.Graphics;
      const loads = view.state.entities
        .filter((e) => e.kind === "harvester")
        .map((vehicle) => {
          const load = objects.find(
            (o) =>
              o.visible &&
              o.texture?.key === "terrain-3d" &&
              o.originY === 0.75 &&
              Math.abs(o.x - vehicle.x * scale) < 8 &&
              Math.abs(o.y - vehicle.y * scale) < 18,
          );
          return {
            id: vehicle.id,
            cargo: vehicle.cargo,
            frame: load?.frame.name,
            holdX: load?.x,
          };
        });
      return {
        loads,
        shards: overlays.commandBuffer.filter((n) => n === 0xdbed9a).length,
      };
    },
    { ticks, scale: WORLD_TO_SCREEN },
  );

test("pickup shards and load stages follow both Harvesters through a gather and move", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.getByRole("button", { name: /^Pause/ }).click();
  // Two vehicles work the same deposit, away from either HQ. Use their actual
  // gather timers, positions and team-specific sprites; neither is selected.
  await page.evaluate(async () => {
    const path = "/src/game/session.ts";
    const { view }: typeof Session = await import(/* @vite-ignore */ path);
    const { state } = view;
    state.map.deposits = [
      { id: 1, x: 12500, y: 6500, amount: 1000, capacity: 1000 },
    ];
    view.selected = [];
    for (const e of state.entities.filter((e) => e.kind === "harvester")) {
      e.x = e.owner === 0 ? 11900 : 13100;
      e.y = 6500;
      e.order = { type: "harvest", depositId: 1 };
      e.path = [];
      e.cargo = 0;
      e.harvestProgress = 0;
    }
  });
  const empty = await cargo(page, 7);
  expect(empty.loads.map((l) => l.frame)).toEqual([undefined, undefined]);
  expect(empty.shards).toBe(0);
  const small = await cargo(page, 1);
  expect(small.loads.map((l) => l.cargo)).toEqual([10, 10]);
  expect(small.loads.map((l) => String(l.frame))).toEqual(["7", "7"]);
  expect(small.shards).toBeGreaterThan(0);
  expect(await cargo(page)).toEqual(small);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const reduced = await cargo(page);
  expect(reduced.loads).toEqual(small.loads);
  expect(reduced.shards).toBe(0);
  const medium = await cargo(page, 32);
  expect(medium.loads.map((l) => l.cargo)).toEqual([50, 50]);
  expect(medium.loads.map((l) => String(l.frame))).toEqual(["6", "6"]);
  const full = await cargo(page, 40);
  expect(full.loads.map((l) => l.cargo)).toEqual([100, 100]);
  expect(full.loads.map((l) => String(l.frame))).toEqual(["4", "4"]);
  const traveling = await cargo(page, 4);
  expect(traveling.loads[0]!.holdX).not.toBe(full.loads[0]!.holdX);
  expect(traveling.loads.map((l) => String(l.frame))).toEqual(["4", "4"]);
});
