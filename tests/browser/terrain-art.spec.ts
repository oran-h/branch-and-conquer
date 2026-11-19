import { expect, test } from "@playwright/test";
import type Phaser from "phaser";
import type { BattleScene } from "../../apps/web/src/game/BattleScene";

test("high-detail ground and rock art keep their map positions through restart", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();

  const inspect = () =>
    page.evaluate(async () => {
      const scenePath = "/src/game/create-renderer.ts";
      const { battle }: { battle: BattleScene } = await import(
        /* @vite-ignore */ scenePath
      );
      const images = battle.children.list.filter(
        (child): child is Phaser.GameObjects.Image => child.type === "Image",
      );
      const ground = images.find(
        (image) => image.texture.key === "battlefield",
      )!;
      const rocks = images
        .filter((image) => image.texture.key === "moss-rocks")
        .map(({ x, y, frame }) => ({ x, y, pixels: frame.width }));
      const { map } = window.__BAC__!.snapshot().state;
      const expectedPositions = map.terrain.flatMap((tile, index) =>
        tile === 1
          ? [
              {
                x: ((index % map.width) + 0.5) * 40,
                y: (Math.floor(index / map.width) + 0.6) * 40,
                pixels: 256,
              },
            ]
          : [],
      );
      return {
        ground: [
          ground.width,
          ground.height,
          ground.displayWidth,
          ground.displayHeight,
        ],
        rocks,
        expectedPositions,
        meadow: battle.textures.exists("verdant-meadow"),
        meadowDetail: battle.textures.exists("meadow-detail"),
        crystals: images.filter((image) => image.texture.key === "terrain-3d")
          .length,
      };
    });

  const checkArt = async () => {
    const art = await inspect();
    expect(art.ground).toEqual([3200, 2240, 1600, 1120]);
    expect(art.rocks).toEqual(art.expectedPositions);
    expect(art.rocks.length).toBeGreaterThan(0);
    expect(art.meadow).toBe(true);
    expect(art.meadowDetail).toBe(true);
    expect(art.crystals).toBeGreaterThan(0);
  };

  await checkArt();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.getByRole("button", { name: "Restart skirmish" }).click();
  await checkArt();
  expect(errors).toEqual([]);
});
