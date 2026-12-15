import { expect, test } from "@playwright/test";
import type Phaser from "phaser";
import type { BattleScene } from "../../apps/web/src/game/BattleScene";
import { restartFromPause } from "./match-controls";

test("unified PBR battlefield ground, fractured granite rocks, and 3D pines load by default and survive restart", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Start skirmish" }).click();

  // No Classic/Realistic style toggle in the top bar.
  await expect(page.locator("#terrain-style")).toHaveCount(0);

  const inspect = () =>
    page.evaluate(async () => {
      const scenePath = "/src/game/create-renderer.ts";
      const { battle }: { battle: BattleScene } = await import(
        /* @vite-ignore */ scenePath
      );
      const images = battle.children.list.filter(
        (child): child is Phaser.GameObjects.Image => child.type === "Image",
      );
      const skirts = battle.children.list
        .filter(
          (child): child is Phaser.GameObjects.TileSprite =>
            child.type === "TileSprite",
        )
        .filter((sprite) => sprite.texture.key === "pbr-grass-lush");
      const ground = images.find(
        (image) => image.texture.key === "battlefield",
      )!;
      const rocks = images.filter(
        (image) => image.texture.key === "granite-rocks",
      );
      const pines = images.filter(
        (image) => image.texture.key === "verdant-pines",
      );
      const crystals = images.filter(
        (image) => image.texture.key === "pbr-crystals",
      );
      const { map } = window.__BAC__!.snapshot().state;
      const rockTiles = map.terrain.filter((tile) => tile === 1).length;
      const depositCount = map.deposits.filter((d) => !d.salvage).length;
      const logical = [map.width * 40, map.height * 40];
      const rocksInBounds = rocks.filter(
        (image) =>
          image.visible &&
          image.x >= 0 &&
          image.x <= logical[0]! &&
          image.y >= 0 &&
          image.y <= logical[1]!,
      ).length;
      const visibleCrystals = crystals.filter((image) => image.visible).length;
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
        skirtCount: skirts.length,
        rockCount: rocks.length,
        rocksInBounds,
        rockTiles,
        pineCount: pines.length,
        pbrGrassLush: battle.textures.exists("pbr-grass-lush"),
        pbrGrassSparse: battle.textures.exists("pbr-grass-sparse"),
        pbrDirtMud: battle.textures.exists("pbr-dirt-mud"),
        pbrGraniteRock: battle.textures.exists("pbr-granite-rock"),
        pbrConcreteWorn: battle.textures.exists("pbr-concrete-worn"),
        pbrCrystals: battle.textures.exists("pbr-crystals"),
        depositCount,
        crystalCount: crystals.length,
        visibleCrystals,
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
    // Wilderness skirt is owned and disposed on terrain rebuild (no leak across resets).
    expect(art.skirtCount).toBe(1);
    // Grouped granite outcrops deduplicate overlapping tiles (at most one sprite per rock tile).
    expect(art.rockCount).toBeGreaterThan(0);
    expect(art.rockCount).toBeLessThanOrEqual(art.rockTiles);
    expect(art.rocksInBounds).toBe(art.rockCount);
    expect(art.pineCount).toBeGreaterThan(0);
    expect(art.pbrGrassLush).toBe(true);
    expect(art.pbrGrassSparse).toBe(true);
    expect(art.pbrDirtMud).toBe(true);
    expect(art.pbrGraniteRock).toBe(true);
    expect(art.pbrConcreteWorn).toBe(true);
    expect(art.pbrCrystals).toBe(true);
    // Every deposit builds 4 PBR crystal sprites; explored deposits are visible while shrouded ones stay hidden.
    expect(art.crystalCount).toBe(art.depositCount * 4);
    expect(art.visibleCrystals).toBeGreaterThanOrEqual(4);
    expect(art.visibleCrystals).toBeLessThanOrEqual(art.crystalCount);
  };

  await checkArt();
  await page.getByRole("button", { name: /^Pause/ }).click();
  await restartFromPause(page);
  await checkArt();
  // Repeat reset to confirm owned wilderness skirt and terrain sprites stay bounded.
  await page.getByRole("button", { name: /^Pause/ }).click();
  await restartFromPause(page);
  await checkArt();
  expect(errors).toEqual([]);
});
