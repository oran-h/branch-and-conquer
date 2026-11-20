import { expect, test } from "@playwright/test";
import type Phaser from "phaser";
import type { BattleScene } from "../../apps/web/src/game/BattleScene";
import { restartFromPause } from "./match-controls";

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
      const logical = [map.width * 40, map.height * 40];
      const renderer = battle.game.renderer;
      const density =
        "getMaxTextureSize" in renderer &&
        renderer.getMaxTextureSize() >= 2 * Math.max(...logical)
          ? 2
          : 1;
      return {
        logical,
        density,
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
    test.info().annotations.push({
      type: "ground texture",
      description: art.ground.join(" × ") + " (density " + art.density + ")",
    });
    expect(art.logical).toEqual([72 * 40, 48 * 40]);
    expect(art.ground).toEqual([
      ...art.logical.map((n) => n * art.density),
      ...art.logical,
    ]);
    expect(art.rocks).toHaveLength(art.expectedPositions.length);
    for (const [i, rock] of art.rocks.entries()) {
      const expected = art.expectedPositions[i]!;
      expect(Math.abs(rock.x - expected.x)).toBeLessThanOrEqual(
        0.04 * 40 + 1e-8,
      );
      expect(rock.y).toBeCloseTo(expected.y, 6);
      expect(rock.pixels).toBe(expected.pixels);
    }
    expect(art.rocks.length).toBeGreaterThan(0);
    expect(art.meadow).toBe(true);
    expect(art.meadowDetail).toBe(true);
    expect(art.crystals).toBeGreaterThan(0);
  };

  await checkArt();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await restartFromPause(page);
  await checkArt();
  expect(errors).toEqual([]);
});
