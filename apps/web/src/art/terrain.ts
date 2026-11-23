import type Phaser from "phaser";
import type { Battlefield } from "@bac/shared";
import { drawAlpineSurface } from "./alpine-surface";
import { settings, type TerrainStyle } from "../settings";
import { drawSurface } from "./battlefield-surface";
import { drawTerrainFeatures } from "./terrain-features";
import { TILE_PIXELS } from "../rendering/metrics";
/**
 * The ground texture: grass, the service road and the base pads. Rocks and
 * crystals stand on it as separate sprites (rendering/TerrainRenderer.ts).
 */
export function createGround(
  scene: Phaser.Scene,
  map: Battlefield,
  seed: number,
  style: TerrainStyle = settings().terrainStyle,
): Phaser.GameObjects.Image {
  const width = map.width * TILE_PIXELS;
  const height = map.height * TILE_PIXELS;
  const renderer = scene.game.renderer;
  // Keep the map in logical pixels while sampling the ground at higher density.
  const density =
    "getMaxTextureSize" in renderer &&
    2 * Math.max(width, height) <= renderer.getMaxTextureSize()
      ? 2
      : 1;
  const canvas = document.createElement("canvas");
  canvas.width = density * width;
  canvas.height = density * height;
  const c = canvas.getContext("2d")!;
  c.scale(density, density);
  let value = seed >>> 0;
  const random = () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 4294967296;
  };
  if (map.id === "alpine-spring") drawAlpineSurface(scene, c, random, map);
  else drawSurface(scene, c, random, map, style);
  drawTerrainFeatures(c, map, random);
  scene.textures.addCanvas("battlefield", canvas);
  return scene.add
    .image(0, 0, "battlefield")
    .setOrigin(0)
    .setDisplaySize(width, height)
    .setDepth(-1);
}
