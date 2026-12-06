import { expect, test } from "@playwright/test";
import { resolve } from "node:path";
import type { BattleScene } from "../../apps/web/src/game/BattleScene";
import type * as Session from "../../apps/web/src/game/session";
import { WORLD_TO_SCREEN } from "../../apps/web/src/rendering/metrics";

/**
 * Building capture (#365 phase 2) on the real screen: a blue Turret on ground
 * red takes changes owner at the territory update, keeps its id, and is
 * redrawn in red's colour. Staged on a paused match, stepping the simulation.
 */
test("a captured Turret keeps its id and is redrawn in the new owner's colour", async ({
  page,
}, info) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();
  await page.waitForFunction(() => window.__BAC__!.viewDrawn());
  await page.getByRole("button", { name: /^Pause/ }).click();
  const simulation = `/@fs/${resolve("packages/simulation/src/index.ts").replaceAll("\\", "/")}`;
  const content = `/@fs/${resolve("packages/content/src/index.ts").replaceAll("\\", "/")}`;

  const result = await page.evaluate(
    async ({ simulation, content, scale }) => {
      const renderer = "/src/game/create-renderer.ts",
        session = "/src/game/session.ts",
        textures = "/src/rendering/sprite-texture.ts";
      const { battle }: { battle: BattleScene } = await import(
        /* @vite-ignore */ renderer
      );
      const { view }: typeof Session = await import(/* @vite-ignore */ session);
      const { spriteTexture } = (await import(
        /* @vite-ignore */ textures
      )) as typeof import("../../apps/web/src/rendering/sprite-texture");
      const { headquarters, spawnEntity, step } = (await import(
        /* @vite-ignore */ simulation
      )) as typeof import("../../packages/simulation/src");
      const { tileCenter, TERRITORY } = (await import(
        /* @vite-ignore */ content
      )) as typeof import("../../packages/content/src");
      const drawn = () =>
        new Promise<void>((r) => battle.sys.game.events.once("postrender", r));
      const sprites = (
        battle as unknown as {
          battlefieldRenderer: {
            entities: {
              spriteFor(id: number): { texture: { key: string } } | undefined;
            };
          };
        }
      ).battlefieldRenderer.entities;
      const state = view.state;
      const hq = headquarters(state, 0)!;
      const hx = Math.floor(hq.x / 1000),
        hy = Math.floor(hq.y / 1000);
      // A blue Turret six tiles east, on blue ground and explored, with red
      // tanks around it and its tile one short of flipping.
      const tx = hx + 6,
        ty = hy;
      const i = ty * state.map.width + tx;
      state.territory!.owner[i] = 0;
      state.explored[0][i] = 1;
      const turret = spawnEntity(state, "turret", 0, tileCenter(tx, ty));
      for (let n = 0; n < 4; n++)
        spawnEntity(state, "tank", 1, tileCenter(tx, ty));
      state.territory!.progress[i] = -(TERRITORY.enemyThreshold - 1);
      state.tick = Math.ceil(state.tick / 10) * 10;
      battle.cameras.main.centerOn(tx * 1000 * scale, ty * 1000 * scale);
      await drawn();
      await drawn();
      const before = sprites.spriteFor(turret.id)?.texture.key ?? null;
      const id = turret.id;
      view.selected = [id];
      await drawn();
      const selectedBefore = [...view.selected];
      step(state);
      await drawn();
      await drawn();
      const after = sprites.spriteFor(turret.id)?.texture.key ?? null;
      const selectedAfter = [...view.selected];
      return {
        selectedBefore,
        selectedAfter,
        before,
        after,
        expectedBefore: spriteTexture("turret", 0),
        expectedAfter: spriteTexture("turret", 1),
        id,
        owner: turret.owner,
        sameEntity: state.entities.some((e) => e.id === id && e === turret),
      };
    },
    { simulation, content, scale: WORLD_TO_SCREEN },
  );

  // The captured building leaves the player's selection (no stale panel).
  expect(result.selectedBefore).toEqual([result.id]);
  expect(result.selectedAfter).toEqual([]);
  expect(result.owner).toBe(1);
  expect(result.sameEntity).toBe(true);
  expect(result.before).toBe(result.expectedBefore);
  expect(result.after).toBe(result.expectedAfter);
  expect(result.after).not.toBe(result.before);
  await page.screenshot({
    path: `test-results/building-capture-${info.project.name}.png`,
  });
});
