import type Phaser from "phaser";
import type { Battlefield } from "@bac/shared";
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

function createUnderlayStamp(
  radius: number,
  innerColor: string,
  outerColor: string,
) {
  const size = Math.ceil(radius * 2);
  const stamp = document.createElement("canvas");
  stamp.width = size;
  stamp.height = size;
  const sc = stamp.getContext("2d")!;
  const g = sc.createRadialGradient(radius, radius, 6, radius, radius, radius);
  g.addColorStop(0, innerColor);
  g.addColorStop(1, outerColor);
  sc.fillStyle = g;
  sc.fillRect(0, 0, size, size);
  return stamp;
}

/** Subtly tints the earth under mountain ridges and dense woodland groves. */
function biomeUnderlays(c: CanvasRenderingContext2D, map: Battlefield) {
  const rockRadius = TILE_PIXELS * 1.1;
  const forestRadius = TILE_PIXELS * 1.05;
  const rockStamp = createUnderlayStamp(rockRadius, "#383d3066", "#383d3000");
  const forestStamp = createUnderlayStamp(
    forestRadius,
    "#1c33185e",
    "#1c331800",
  );
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const tile = map.terrain[y * map.width + x];
      const cx = (x + 0.5) * TILE_PIXELS;
      const cy = (y + 0.5) * TILE_PIXELS;
      if (tile === 1) c.drawImage(rockStamp, cx - rockRadius, cy - rockRadius);
      else if (tile === 4)
        c.drawImage(forestStamp, cx - forestRadius, cy - forestRadius);
    }
  }
}

function strokeRoad(
  c: CanvasRenderingContext2D,
  route: Path2D,
  outerScale = 1,
) {
  c.save();
  c.lineCap = "round";
  c.lineJoin = "round";
  for (const [width, color] of [
    [68 * outerScale, "#7a583816"],
    [54 * outerScale, "#a4895628"],
    [42 * outerScale, "#b89a6c3e"],
    [30 * outerScale, "#b1966d66"],
  ] as const) {
    c.lineWidth = width;
    c.strokeStyle = color;
    c.stroke(route);
  }
  for (const track of [-8 * outerScale, 8 * outerScale]) {
    c.save();
    c.translate(0, track);
    c.lineWidth = 3.6 * outerScale;
    c.strokeStyle = "#4c3b2c52";
    c.stroke(route);
    c.translate(0, 1.8);
    c.lineWidth = 1.4;
    c.strokeStyle = "#dec39266";
    c.stroke(route);
    c.restore();
  }
  c.restore();
}

function roadNetwork(
  c: CanvasRenderingContext2D,
  random: () => number,
  map: Battlefield,
) {
  const pt = (tx: number, ty: number) => ({
    x: tx * TILE_PIXELS,
    y: ty * TILE_PIXELS,
  });
  const blue = pt(8.5, 37.5);
  const westBridge = pt(27.5, 24.5);
  const midCenter = pt(35.5, 23.5);
  const eastBridge = pt(43.5, 23.0);
  const red = pt(63.5, 10.5);

  // Main armored highway passing through the two Mid-Island bridges
  const mainHighway = new Path2D();
  mainHighway.moveTo(blue.x, blue.y);
  mainHighway.quadraticCurveTo(
    18 * TILE_PIXELS,
    31 * TILE_PIXELS,
    westBridge.x,
    westBridge.y,
  );
  mainHighway.lineTo(midCenter.x, midCenter.y);
  mainHighway.lineTo(eastBridge.x, eastBridge.y);
  mainHighway.quadraticCurveTo(
    53 * TILE_PIXELS,
    16 * TILE_PIXELS,
    red.x,
    red.y,
  );
  strokeRoad(c, mainHighway, 1);

  // Secondary flank trails routing cleanly over the canal & flank bridges
  const northFlank = new Path2D();
  northFlank.moveTo(blue.x, blue.y);
  northFlank.quadraticCurveTo(
    13 * TILE_PIXELS,
    27 * TILE_PIXELS,
    11 * TILE_PIXELS,
    17 * TILE_PIXELS,
  );
  northFlank.quadraticCurveTo(
    9.5 * TILE_PIXELS,
    11 * TILE_PIXELS,
    15 * TILE_PIXELS,
    9.5 * TILE_PIXELS,
  );
  northFlank.lineTo(25.5 * TILE_PIXELS, 8 * TILE_PIXELS);
  northFlank.quadraticCurveTo(41 * TILE_PIXELS, 6 * TILE_PIXELS, red.x, red.y);
  strokeRoad(c, northFlank, 0.72);

  const southFlank = new Path2D();
  southFlank.moveTo(red.x, red.y);
  southFlank.quadraticCurveTo(
    58 * TILE_PIXELS,
    20 * TILE_PIXELS,
    60 * TILE_PIXELS,
    31 * TILE_PIXELS,
  );
  southFlank.quadraticCurveTo(
    62 * TILE_PIXELS,
    37 * TILE_PIXELS,
    56 * TILE_PIXELS,
    38.5 * TILE_PIXELS,
  );
  southFlank.lineTo(46.5 * TILE_PIXELS, 40 * TILE_PIXELS);
  southFlank.quadraticCurveTo(
    30 * TILE_PIXELS,
    41.5 * TILE_PIXELS,
    blue.x,
    blue.y,
  );
  strokeRoad(c, southFlank, 0.72);

  // Grit & gravel speckles along the main axis
  c.save();
  for (let i = 0; i < 2800; i++) {
    const t = random();
    const x =
      blue.x + (red.x - blue.x) * t + (random() - 0.5) * TILE_PIXELS * 3.2;
    const y =
      blue.y +
      (red.y - blue.y) * t +
      (random() - 0.5) * TILE_PIXELS * 2.4 +
      Math.sin(t * Math.PI * 2) * 18;
    if (
      x < 0 ||
      y < 0 ||
      x >= map.width * TILE_PIXELS ||
      y >= map.height * TILE_PIXELS
    )
      continue;
    c.fillStyle = random() < 0.5 ? "#4a3b2a3c" : "#ebd4a03a";
    c.fillRect(x, y, 0.8 + random() * 2.8, 1);
  }
  c.restore();
}

function waterAndBridges(
  c: CanvasRenderingContext2D,
  random: () => number,
  map: Battlefield,
) {
  const tileAt = (tx: number, ty: number) =>
    tx < 0 || ty < 0 || tx >= map.width || ty >= map.height
      ? -1
      : map.terrain[ty * map.width + tx]!;

  const isAquatic = (tx: number, ty: number) => {
    const t = tileAt(tx, ty);
    return t === 2 || t === 3;
  };

  c.save();

  // Pass 1: Continuous organic shoreline dry bank + wet bank (batched into 2 path fills)
  const dryR = TILE_PIXELS * 0.76;
  const wetR = TILE_PIXELS * 0.65;
  c.fillStyle = "#6c6445";
  c.beginPath();
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      if (!isAquatic(x, y)) continue;
      if (
        isAquatic(x, y - 1) &&
        isAquatic(x, y + 1) &&
        isAquatic(x - 1, y) &&
        isAquatic(x + 1, y)
      )
        continue;
      const cx = (x + 0.5) * TILE_PIXELS,
        cy = (y + 0.5) * TILE_PIXELS;
      c.moveTo(cx + dryR, cy);
      c.arc(cx, cy, dryR, 0, Math.PI * 2);
    }
  }
  c.fill();

  c.fillStyle = "#3f4630";
  c.beginPath();
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      if (!isAquatic(x, y)) continue;
      if (
        isAquatic(x, y - 1) &&
        isAquatic(x, y + 1) &&
        isAquatic(x - 1, y) &&
        isAquatic(x + 1, y)
      )
        continue;
      const cx = (x + 0.5) * TILE_PIXELS,
        cy = (y + 0.5) * TILE_PIXELS;
      c.moveTo(cx + wetR, cy);
      c.arc(cx, cy, wetR, 0, Math.PI * 2);
    }
  }
  c.fill();

  // Pass 2: Seamless deep teal water fill (+1px overlap eliminates grid lines completely)
  c.fillStyle = "#194f68";
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      if (!isAquatic(x, y)) continue;
      c.fillRect(
        x * TILE_PIXELS - 1,
        y * TILE_PIXELS - 1,
        TILE_PIXELS + 2,
        TILE_PIXELS + 2,
      );
    }
  }

  // Pass 3: Deep channel center + shallow coastal highlight ONLY against dry land
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      if (!isAquatic(x, y)) continue;
      const px = x * TILE_PIXELS,
        py = y * TILE_PIXELS;
      const n = isAquatic(x, y - 1),
        s = isAquatic(x, y + 1),
        w = isAquatic(x - 1, y),
        e = isAquatic(x + 1, y);

      if (n && s && w && e) {
        c.fillStyle = "#123c5299";
        c.fillRect(px - 1, py - 1, TILE_PIXELS + 2, TILE_PIXELS + 2);
      }

      // Coastal shallows along land borders only
      c.fillStyle = "#2d7c9988";
      if (!n) c.fillRect(px, py, TILE_PIXELS, 8);
      if (!s) c.fillRect(px, py + TILE_PIXELS - 8, TILE_PIXELS, 8);
      if (!w) c.fillRect(px, py, 8, TILE_PIXELS);
      if (!e) c.fillRect(px + TILE_PIXELS - 8, py, 8, TILE_PIXELS);

      c.fillStyle = "#91b8ad66";
      if (!n) c.fillRect(px, py, TILE_PIXELS, 2);
      if (!s) c.fillRect(px, py + TILE_PIXELS - 2, TILE_PIXELS, 2);
      if (!w) c.fillRect(px, py, 2, TILE_PIXELS);
      if (!e) c.fillRect(px + TILE_PIXELS - 2, py, 2, TILE_PIXELS);

      // Diagonal cel-shaded river flow shimmer & ripples on water tiles
      if (tileAt(x, y) === 2) {
        c.fillStyle = "#7ed0ed34";
        const rx = px + 6 + random() * 18;
        const ry = py + 8 + random() * 24;
        c.fillRect(rx, ry, 10 + random() * 14, 2);
        if (random() < 0.55) {
          c.fillStyle = "#0b2a3b44";
          c.fillRect(px + 8 + random() * 16, py + 14 + random() * 18, 12, 2);
        }
      }
    }
  }

  // Pass 4: Water cast shadows under bridges
  c.fillStyle = "#081c2866";
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      if (tileAt(x, y) !== 3) continue;
      c.fillRect(
        x * TILE_PIXELS + 5,
        y * TILE_PIXELS + 6,
        TILE_PIXELS,
        TILE_PIXELS,
      );
    }
  }

  // Pass 5: Red Alert style heavy concrete & steel tactical bridges (terrain === 3)
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      if (tileAt(x, y) !== 3) continue;
      const px = x * TILE_PIXELS,
        py = y * TILE_PIXELS;
      const nBridge = tileAt(x, y - 1) === 3;
      const sBridge = tileAt(x, y + 1) === 3;
      const wBridge = tileAt(x - 1, y) === 3;
      const eBridge = tileAt(x + 1, y) === 3;
      const horizontalSpan = wBridge || eBridge || (!nBridge && !sBridge);

      // Approach ramps / stone abutments where bridge meets land
      c.fillStyle = "#52554c";
      if (!isAquatic(x - 1, y)) c.fillRect(px - 8, py + 2, 10, TILE_PIXELS - 4);
      if (!isAquatic(x + 1, y))
        c.fillRect(px + TILE_PIXELS - 2, py + 2, 10, TILE_PIXELS - 4);
      if (!isAquatic(x, y - 1)) c.fillRect(px + 2, py - 8, TILE_PIXELS - 4, 10);
      if (!isAquatic(x, y + 1))
        c.fillRect(px + 2, py + TILE_PIXELS - 2, TILE_PIXELS - 4, 10);

      // Continuous armored deck base (seamless between adjacent bridge tiles)
      c.fillStyle = "#484c45";
      c.fillRect(px - 0.5, py - 0.5, TILE_PIXELS + 1, TILE_PIXELS + 1);
      c.fillStyle = "#7a7d72";
      c.fillRect(
        px + (wBridge ? 0 : 2),
        py + (nBridge ? 0 : 2),
        TILE_PIXELS - (wBridge ? 0 : 2) - (eBridge ? 0 : 2),
        TILE_PIXELS - (nBridge ? 0 : 2) - (sBridge ? 0 : 2),
      );

      // Steel expansion joints & subtle surface treads
      c.fillStyle = "#3a3d3755";
      if (horizontalSpan) {
        c.fillRect(px, py + 4, TILE_PIXELS, 1.5);
        c.fillRect(px, py + TILE_PIXELS - 5.5, TILE_PIXELS, 1.5);
        for (let sx = 10; sx < TILE_PIXELS; sx += 16)
          c.fillRect(px + sx, py + 5, 1.5, TILE_PIXELS - 10);
      } else {
        c.fillRect(px + 4, py, 1.5, TILE_PIXELS);
        c.fillRect(px + TILE_PIXELS - 5.5, py, 1.5, TILE_PIXELS);
        for (let sy = 10; sy < TILE_PIXELS; sy += 16)
          c.fillRect(px + 5, py + sy, TILE_PIXELS - 10, 1.5);
      }

      // Roadway yellow-ivory lane divider markings down the middle of 2- or 3-tile bridges
      c.fillStyle = "#dcd09c7a";
      if (horizontalSpan && nBridge && sBridge) {
        c.fillRect(px + 6, py + TILE_PIXELS / 2 - 1.5, 12, 3);
        c.fillRect(px + 26, py + TILE_PIXELS / 2 - 1.5, 12, 3);
      } else if (sBridge && tileAt(x, y - 1) !== 3 && tileAt(x, y + 2) !== 3) {
        c.fillRect(px + 6, py + TILE_PIXELS - 2, 12, 3);
        c.fillRect(px + 26, py + TILE_PIXELS - 2, 12, 3);
      } else if (eBridge && tileAt(x - 1, y) !== 3 && tileAt(x + 2, y) !== 3) {
        c.fillRect(px + TILE_PIXELS - 2, py + 6, 3, 12);
        c.fillRect(px + TILE_PIXELS - 2, py + 26, 3, 12);
      }

      // Steel guardrails & warning trim strictly along water-facing edges (tile === 2)
      const drawRail = (
        rx: number,
        ry: number,
        rw: number,
        rh: number,
        horiz: boolean,
      ) => {
        c.fillStyle = "#242c2a";
        c.fillRect(rx, ry, rw, rh);
        c.fillStyle = "#cfc397";
        c.fillRect(
          rx + (horiz ? 2 : 1.5),
          ry + (horiz ? 1.5 : 2),
          rw - (horiz ? 4 : 3),
          rh - (horiz ? 3 : 4),
        );
      };
      if (tileAt(x, y - 1) === 2) drawRail(px, py, TILE_PIXELS, 5, true);
      if (tileAt(x, y + 1) === 2)
        drawRail(px, py + TILE_PIXELS - 5, TILE_PIXELS, 5, true);
      if (tileAt(x - 1, y) === 2) drawRail(px, py, 5, TILE_PIXELS, false);
      if (tileAt(x + 1, y) === 2)
        drawRail(px + TILE_PIXELS - 5, py, 5, TILE_PIXELS, false);
    }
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
  map: Battlefield,
): void {
  const width = map.width * TILE_PIXELS;
  const height = map.height * TILE_PIXELS;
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
  biomeUnderlays(c, map);
  roadNetwork(c, random, map);
  waterAndBridges(c, random, map);
  motorPool(c, 8.5 * TILE_PIXELS, 37.5 * TILE_PIXELS, 0);
  motorPool(c, 63.5 * TILE_PIXELS, 10.5 * TILE_PIXELS, 1);
}
