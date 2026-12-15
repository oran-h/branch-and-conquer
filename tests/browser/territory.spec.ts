import { expect, test } from "@playwright/test";
import { resolve } from "node:path";
import type Phaser from "phaser";
import type { BattleScene } from "../../apps/web/src/game/BattleScene";
import type * as Session from "../../apps/web/src/game/session";
import { WORLD_TO_SCREEN } from "../../apps/web/src/rendering/metrics";

/**
 * The territory border (#365) is drawn below every unit, from the observed
 * state: a tile on unexplored ground shows no owner until it is explored.
 * Staged on a paused match by writing the territory directly.
 */
test("draws the territory border below units and hides it on unexplored ground", async ({
  page,
}, info) => {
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
      const { view, observed }: typeof Session = await import(
        /* @vite-ignore */ session
      );
      const { headquarters, isExplored } = (await import(
        /* @vite-ignore */ simulation
      )) as typeof import("../../packages/simulation/src");
      const drawn = () =>
        new Promise<void>((r) => battle.sys.game.events.once("postrender", r));
      const state = view.state;
      const blue = headquarters(state, 0)!;
      battle.cameras.main.centerOn(blue.x * scale, blue.y * scale);
      await drawn();

      const image = battle.children.getByName(
        "territory",
      ) as Phaser.GameObjects.Image | null;
      const lowestEntity = Math.min(
        ...(battle.children.list as Phaser.GameObjects.Image[])
          .filter((o) => o !== image && o.depth > 2)
          .map((o) => o.depth),
      );

      // An unexplored tile next to the red base, given to red.
      const red = headquarters(state, 1)!;
      const tx = Math.floor(red.x / 1000) - 10,
        ty = Math.floor(red.y / 1000);
      const i = ty * state.map.width + tx;
      const exploredBefore = isExplored(state, 0, tx, ty);
      state.territory!.owner[i] = 1;
      await drawn();
      const hiddenOwner = observed().territory!.owner[i];
      state.explored[0][i] = 1;
      await drawn();
      const shownOwner = observed().territory!.owner[i];
      return {
        hasImage: image !== null,
        imageDepth: image?.depth ?? null,
        lowestEntity,
        exploredBefore,
        hiddenOwner,
        shownOwner,
      };
    },
    { simulation, scale: WORLD_TO_SCREEN },
  );

  expect(result.hasImage).toBe(true);
  expect(result.imageDepth).toBeLessThan(result.lowestEntity);
  expect(result.exploredBefore).toBe(false);
  expect(result.hiddenOwner).toBe(-1);
  expect(result.shownOwner).toBe(1);
  await page.screenshot({
    path: `test-results/territory-${info.project.name}.png`,
  });
});

/**
 * The three ground states (#365) differ by pattern, not only by color: own
 * ground cut off from the headquarters has a dashed border and a lighter
 * tint, and a tile being captured carries diagonal stripes.
 */
test("draws cut-off ground dashed and contested ground striped", async ({
  page,
}, info) => {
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
      const { headquarters, isOwnable } = (await import(
        /* @vite-ignore */ simulation
      )) as typeof import("../../packages/simulation/src");
      const drawn = () =>
        new Promise<void>((r) => battle.sys.game.events.once("postrender", r));
      const state = view.state;
      const { width } = state.map;
      const hq = headquarters(state, 0)!;
      const hx = Math.floor(hq.x / 1000),
        hy = Math.floor(hq.y / 1000);
      // A 3 × 3 blue pocket 12 tiles east of the base, all ground, explored,
      // with neutral ground between it and the starting territory.
      let px = hx + 12;
      const ownable = (x: number) =>
        [-1, 0, 1].every((dy) =>
          [-1, 0, 1].every((dx) => isOwnable(state, x + dx, hy + dy)),
        );
      while (!ownable(px)) px++;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const i = (hy + dy) * width + px + dx;
          state.territory!.owner[i] = 0;
          state.explored[0][i] = 1;
        }
      // A contested tile at the edge of the starting territory.
      const contested = hy * width + hx + 7;
      state.territory!.progress[contested] = -300;
      battle.cameras.main.centerOn(
        ((hx + px) / 2) * 1000 * scale,
        hq.y * scale,
      );
      await drawn();
      await drawn();

      const texture = battle.textures.get(
        "territory",
      ) as Phaser.Textures.CanvasTexture;
      const n = texture.width / width;
      // The east edge of the pocket's centre-right tile, every texture row.
      const column = Array.from({ length: n }, (_, row) => {
        const x = (px + 1) * n + n - 1,
          y = hy * n + row;
        return texture.getContext().getImageData(x, y, 1, 1).data[3]!;
      });
      const home = texture
        .getContext()
        .getImageData((hx + 2) * n + n / 2, hy * n + n / 2, 1, 1).data[3]!;
      const pocket = texture
        .getContext()
        .getImageData(px * n + n / 2, hy * n + n / 2, 1, 1).data[3]!;
      const stripes = (battle.children.list as Phaser.GameObjects.Graphics[])
        .filter((o) => o.type === "Graphics" && o.depth === 1.5)
        .map(
          (g) =>
            (g as unknown as { commandBuffer: unknown[] }).commandBuffer.length,
        );
      return { column, home, pocket, stripes };
    },
    { simulation, scale: WORLD_TO_SCREEN },
  );

  // Dashed: the border column alternates between line and tint.
  expect(new Set(result.column).size).toBe(2);
  // Lighter tint inside the pocket than inside the connected base.
  expect(result.pocket).toBeLessThan(result.home);
  // The stripes layer has drawing commands for the contested tile.
  expect(result.stripes.some((count) => count > 0)).toBe(true);
  await page.screenshot({
    path: `test-results/territory-states-${info.project.name}.png`,
  });
});
