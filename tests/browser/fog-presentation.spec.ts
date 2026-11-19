import { expect, test } from "@playwright/test";
import { resolve } from "node:path";
import type Phaser from "phaser";
import type { BattleScene } from "../../apps/web/src/game/BattleScene";
import type * as Session from "../../apps/web/src/game/session";
import { WORLD_TO_SCREEN } from "../../apps/web/src/rendering/metrics";

/**
 * The headquarters health text and track (#214), wreck smoke (#197) and a
 * Harvester's carried load (#212) are drawn from the observed state, so an
 * enemy on unexplored ground shows none of them. Staged: the enemy pieces
 * are placed and destroyed directly, then the battlefield is marked explored
 * as if scouted.
 */
test("hides an enemy's headquarters health, wreck smoke and Harvester load until explored", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await page.getByRole("button", { name: /^Pause/ }).click();
  const simulation = `/@fs/${resolve("packages/simulation/src/index.ts").replaceAll("\\", "/")}`;

  const result = await page.evaluate(
    async ({ simulation, scale }) => {
      const renderer = "/src/game/create-renderer.ts",
        session = "/src/game/session.ts";
      const { battle }: { battle: BattleScene } = await import(
        /* @vite-ignore */ renderer
      );
      const { view }: typeof Session = await import(/* @vite-ignore */ session);
      const { spawnEntity, isExplored } = (await import(
        /* @vite-ignore */ simulation
      )) as typeof import("../../packages/simulation/src");
      const drawn = () =>
        new Promise<void>((r) => battle.sys.game.events.once("postrender", r));
      const state = view.state;
      const tile = (e: { x: number; y: number }) =>
        [Math.floor(e.x / 1000), Math.floor(e.y / 1000)] as const;
      const hq = state.entities.find(
        (e) => e.owner === 1 && e.kind === "headquarters",
      )!;
      const harvester = state.entities.find(
        (e) => e.owner === 1 && e.kind === "harvester",
      )!;
      // Bring the enemy Harvester beside its headquarters, loaded.
      Object.assign(harvester, { x: hq.x - 2000, y: hq.y + 2000, cargo: 60 });
      harvester.order = { type: "idle" };
      // Look at the enemy base, so nothing is hidden only by being off-screen.
      battle.cameras.main.centerOn(hq.x * scale, hq.y * scale);
      const tank = (x: number) =>
        spawnEntity(state, "tank", 1, { x, y: hq.y - 2000 });

      const look = async () => {
        await drawn();
        const label = battle.children.getByName(
          `health-${hq.id}`,
        ) as Phaser.GameObjects.BitmapText | null;
        const load = (battle.children.list as Phaser.GameObjects.Image[]).find(
          (o) =>
            o.visible &&
            o.texture?.key === "terrain-3d" &&
            o.originY === 0.75 &&
            Math.abs(o.x - harvester.x * scale) < 8 &&
            Math.abs(o.y - harvester.y * scale) < 18,
        );
        const view = battle.cameras.main.worldView;
        return {
          onScreen: [hq, harvester].every((e) =>
            view.contains(e.x * scale, e.y * scale),
          ),
          health: label?.visible ? label.text : null,
          load: !!load,
          smoke: window.__BAC__!.smoke().length,
        };
      };

      // Hidden: destroy a Tank beside the enemy base.
      const first = tank(hq.x - 2000);
      const unexplored = [hq, harvester, first].every(
        (e) => !isExplored(state, 0, ...tile(e)),
      );
      // As in play, the Tank exists for a frame before it is destroyed.
      await drawn();
      first.health = 0;
      window.__BAC__!.advance(1);
      const hidden = await look();

      // Scouted: the same enemy pieces, and a second Tank destroyed.
      state.explored[0]!.fill(1);
      const second = tank(hq.x + 2000);
      await drawn();
      second.health = 0;
      window.__BAC__!.advance(1);
      const shown = await look();
      return { unexplored, hidden, shown, max: hq.maxHealth, now: hq.health };
    },
    { simulation, scale: WORLD_TO_SCREEN },
  );

  expect(result.unexplored).toBe(true);
  expect(result.hidden).toEqual({
    onScreen: true,
    health: null,
    load: false,
    smoke: 0,
  });
  expect(result.shown).toEqual({
    onScreen: true,
    health: `${result.now}/${result.max}`,
    load: true,
    smoke: 1,
  });
});
