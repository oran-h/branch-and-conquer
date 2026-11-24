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

  const toggle = page.locator("#terrain-style");
  await expect(toggle).toHaveText("Terrain: Classic");
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect(toggle).toHaveText("Terrain: Realistic");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");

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

test("terrain style defaults to Classic, switches whole map atomically, and persists", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();

  const toggle = page.locator("#terrain-style");
  const inspectTerrain = () =>
    page.evaluate(async () => {
      const scenePath = "/src/game/create-renderer.ts";
      const { battle }: { battle: BattleScene } = await import(
        /* @vite-ignore */ scenePath
      );
      const images = battle.children.list.filter(
        (child): child is Phaser.GameObjects.Image => child.type === "Image",
      );
      const canvas = battle.textures
        .get("battlefield")
        .getSourceImage() as HTMLCanvasElement;
      const ctx = canvas.getContext("2d")!;
      const samples: number[] = [];
      for (let row = 1; row <= 4; row++) {
        for (let col = 1; col <= 4; col++) {
          const x = Math.floor((canvas.width * col) / 5);
          const y = Math.floor((canvas.height * row) / 5);
          const [r, g, b] = ctx.getImageData(x, y, 1, 1).data;
          samples.push(r!, g!, b!);
        }
      }
      return {
        mossRocks: images.filter((i) => i.texture.key === "moss-rocks").length,
        classicAndCrystals: images.filter((i) => i.texture.key === "terrain-3d")
          .length,
        crystals: images
          .filter(
            (i) => i.texture.key === "terrain-3d" && Number(i.frame.name) >= 4,
          )
          .map((i) => ({
            x: i.x,
            y: i.y,
            w: i.displayWidth,
            h: i.displayHeight,
            frame: String(i.frame.name),
            visible: i.visible,
          })),
        trees: images
          .filter((i) => i.texture.key.startsWith("terrain-tree-"))
          .map((i) => ({
            x: i.x,
            y: i.y,
            w: i.displayWidth,
            h: i.displayHeight,
            key: i.texture.key,
            visible: i.visible,
          })),
        groundFingerprint: samples.join(","),
      };
    });

  await expect(toggle).toHaveText("Terrain: Classic");
  const classicState = await inspectTerrain();
  expect(classicState.mossRocks).toBe(0);
  expect(classicState.classicAndCrystals).toBeGreaterThan(0);
  expect(classicState.crystals.length).toBeGreaterThan(0);
  expect(classicState.trees.length).toBeGreaterThan(0);

  await toggle.click();
  await expect(toggle).toHaveText("Terrain: Realistic");
  const realisticState = await inspectTerrain();
  expect(realisticState.mossRocks).toBeGreaterThan(0);
  expect(realisticState.classicAndCrystals).toBeLessThan(
    classicState.classicAndCrystals,
  );
  expect(realisticState.crystals).toEqual(classicState.crystals);
  expect(realisticState.trees).toEqual(classicState.trees);
  expect(realisticState.groundFingerprint).not.toBe(
    classicState.groundFingerprint,
  );

  // Verify persistence in localStorage and sync with Settings dialog.
  const stored = await page.evaluate(() =>
    localStorage.getItem("bac-settings"),
  );
  expect(JSON.parse(stored!).terrainStyle).toBe("realistic");

  await page.getByRole("button", { name: /^Pause/ }).click();
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(
    page.locator('input[name="terrain-style"][value="realistic"]'),
  ).toBeChecked();
  await page.locator('input[name="terrain-style"][value="classic"]').click();
  await expect(toggle).toHaveText("Terrain: Classic");
  const backToClassic = await inspectTerrain();
  expect(backToClassic.mossRocks).toBe(0);
  expect(backToClassic.classicAndCrystals).toBe(
    classicState.classicAndCrystals,
  );
  expect(backToClassic.crystals).toEqual(classicState.crystals);
  expect(backToClassic.trees).toEqual(classicState.trees);
  expect(backToClassic.groundFingerprint).toBe(classicState.groundFingerprint);
  const storedAfter = await page.evaluate(() =>
    localStorage.getItem("bac-settings"),
  );
  expect(JSON.parse(storedAfter!).terrainStyle).toBe("classic");
  expect(errors).toEqual([]);
});
