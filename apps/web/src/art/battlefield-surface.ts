import type Phaser from "phaser";
import meadowUrl from "./verdant-meadow.jpg";
import meadowDetailUrl from "./meadow-detail.jpg";
import { TILE_PIXELS } from "../rendering/metrics";
import { TEAM_COLORS } from "./entity-textures";

const MEADOW = "verdant-meadow";
const MEADOW_DETAIL = "meadow-detail";
const MEADOW_DETAIL_REPEAT = 256;

export function preloadSurface(scene: Phaser.Scene): void {
  scene.load.image(MEADOW, meadowUrl);
  scene.load.image(MEADOW_DETAIL, meadowDetailUrl);
}

function serviceRoad(c: CanvasRenderingContext2D, random: () => number) {
  const route = new Path2D();
  route.moveTo(220, 540);
  route.bezierCurveTo(603, 390, 986, 735, 1380, 580);
  c.save();
  c.lineCap = "round";
  // Feather the shoulders into the meadow, keeping the road underneath obstacles.
  for (const [width, color] of [
    [68, "#805c3b12"],
    [56, "#a88d5828"],
    [45, "#bb9c6d38"],
    [33, "#b69b7260"],
  ] as const) {
    c.lineWidth = width;
    c.strokeStyle = color;
    c.stroke(route);
  }
  for (const track of [-9, 9]) {
    c.save();
    c.translate(0, track);
    c.lineWidth = 4;
    c.strokeStyle = "#503e2f55";
    c.stroke(route);
    c.translate(0, 2);
    c.lineWidth = 1.5;
    c.strokeStyle = "#e0c49370";
    c.stroke(route);
    c.restore();
  }
  // Broken grains along the tracks soften the continuous tire grooves.
  for (let i = 0; i < 3800; i++) {
    const t = random(),
      u = 1 - t;
    const x =
      u * u * u * 220 +
      3 * u * u * t * 603 +
      3 * u * t * t * 986 +
      t * t * t * 1380;
    const y =
      u * u * u * 540 +
      3 * u * u * t * 390 +
      3 * u * t * t * 735 +
      t * t * t * 580 +
      (random() - 0.5) * 58;
    c.fillStyle = random() < 0.5 ? "#4c3e2c47" : "#f0d9a245";
    c.fillRect(x, y, 0.8 + random() * 3, 1);
  }
  c.restore();
}

function motorPool(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  team: 0 | 1,
) {
  c.save();
  c.translate(x, y);
  const pad = new Path2D();
  pad.moveTo(-71, -56);
  pad.lineTo(-59, -68);
  pad.lineTo(59, -68);
  pad.lineTo(71, -56);
  pad.lineTo(71, 56);
  pad.lineTo(59, 68);
  pad.lineTo(-59, 68);
  pad.lineTo(-71, 56);
  pad.closePath();
  c.fillStyle = "#363d39";
  c.fill(pad);
  c.lineWidth = 4;
  c.strokeStyle = "#464437";
  c.stroke(pad);
  c.save();
  c.clip(pad);
  for (let row = 0; row < 4; row++)
    for (let col = 0; col < 4; col++) {
      const sx = -72 + col * 36,
        sy = -68 + row * 34;
      c.fillStyle = (row + col) % 3 === 0 ? "#676c61" : "#62675d";
      c.fillRect(sx + 1, sy + 1, 35, 33);
      c.fillStyle = "#a8ad9638";
      c.fillRect(sx + 2, sy + 2, 33, 1);
      c.fillStyle = "#363f3b";
      c.fillRect(sx + 4, sy + 4, 2, 2);
    }
  for (const sign of [-1, 1]) {
    c.fillStyle = "#303932";
    c.fillRect(sign < 0 ? -73 : 62, -38, 11, 76);
    for (let j = -35; j < 36; j += 13) {
      c.fillStyle = "#b5a772";
      c.save();
      c.translate(sign < 0 ? -71 : 64, j);
      c.transform(1, -0.5, 0, 1, 0, 0);
      c.fillRect(0, 0, 7, 5);
      c.restore();
    }
    c.fillStyle = TEAM_COLORS[team];
    c.fillRect(-18, sign * 59 - 1, 36, 3);
    c.fillStyle = "#d1d2af";
    c.fillRect(-30, sign * 59 - 1, 6, 3);
    c.fillRect(24, sign * 59 - 1, 6, 3);
  }
  c.restore();
  c.restore();
}

export function drawSurface(
  scene: Phaser.Scene,
  c: CanvasRenderingContext2D,
  random: () => number,
  width: number,
  height: number,
): void {
  c.fillStyle = "#566341";
  c.fillRect(0, 0, width, height);
  if (scene.textures.exists(MEADOW)) {
    c.drawImage(
      scene.textures.get(MEADOW).getSourceImage() as HTMLImageElement,
      0,
      0,
      width,
      height,
    );
    c.fillStyle = "#233d3530";
    c.fillRect(0, 0, width, height);
  }
  if (scene.textures.exists(MEADOW_DETAIL)) {
    const detail = scene.textures
      .get(MEADOW_DETAIL)
      .getSourceImage() as HTMLImageElement;
    const pattern = c.createPattern(detail, "repeat");
    if (pattern) {
      const scale = MEADOW_DETAIL_REPEAT / detail.width;
      pattern.setTransform(new DOMMatrix().scale(scale));
      c.save();
      c.globalCompositeOperation = "soft-light";
      c.globalAlpha = 0.56;
      c.fillStyle = pattern;
      c.fillRect(0, 0, width, height);
      c.restore();
    }
  }
  serviceRoad(c, random);
  motorPool(c, 5.5 * TILE_PIXELS, 13.5 * TILE_PIXELS, 0);
  motorPool(c, 34.5 * TILE_PIXELS, 14.5 * TILE_PIXELS, 1);
}
